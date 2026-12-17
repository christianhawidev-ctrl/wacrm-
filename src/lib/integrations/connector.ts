// ============================================================
// Integration Hub connector — SSRF-safe outbound fetch.
//
// This is the DNS-rebinding / TOCTOU closure for the Integration
// Hub. `url-guard.ts` validates the *hostname* and (via
// resolveAndValidateHost) the *resolved* addresses at request time,
// but the stock `fetch` re-resolves the hostname itself, leaving a
// window where a resolver could hand back a different (private)
// address than the one we validated.
//
// To remove that window we build an undici `Agent` whose `connect`
// resolves the hostname, refuses any private/loopback/link-local/
// metadata address, and then opens the TLS socket directly to one of
// the *validated* IPs while keeping the original hostname as the
// SNI / certificate server name. The connection is therefore pinned
// to an address we have already vetted — there is no second,
// un-vetted resolution.
//
// Server-only: imports node:dns / node:tls and undici.
// ============================================================

import tls from "node:tls";
import dns from "node:dns";
import { Agent, buildConnector } from "undici";
import { assertSafeResolvedIps } from "./url-guard";

// `buildConnector.connector` is the undici `connect` option signature.
type Connector = buildConnector.connector;
// undici's Options lacks `signal`; it is passed at runtime by fetch.
type ConnectorOptions = buildConnector.Options & { signal?: AbortSignal };

/** Resolve `hostname` and return only addresses that pass the guard. */
export async function resolvePublicAddresses(
  hostname: string,
): Promise<string[]> {
  const addrs = await dns.promises.lookup(hostname, { all: true });
  const ips = addrs.map((a) => a.address);
  assertSafeResolvedIps(ips);
  return ips;
}

/**
 * undici connector that pins the socket to a validated IP. Exported
 * (not just used internally) so it can be unit-tested directly.
 */
export const pinnedConnect: Connector = (opts, callback) => {
  const o = opts as ConnectorOptions;
  const hostname = (o.hostname ?? o.host ?? "").toString();
  const port = Number(o.port);
  const servername = (o.servername ?? hostname).toString();
  const signal = o.signal;

  resolvePublicAddresses(hostname)
    .then((ips) => {
      // Pin to the first validated address; SNI/peer-cert use the
      // original hostname so the TLS handshake still validates against
      // the real certificate. tls.connect does not accept AbortSignal,
      // so we honour it via a listener that destroys the socket.
      const socket = tls.connect(
        {
          host: ips[0],
          port,
          servername,
          // Default cert validation (rejectUnauthorized: true).
        },
        () => callback(null, socket),
      );
      if (signal) {
        if (signal.aborted) {
          socket.destroy();
          return callback(
            new DOMException("The operation was aborted", "AbortError"),
            null,
          );
        }
        signal.addEventListener(
          "abort",
          () => socket.destroy(),
          { once: true },
        );
      }
      socket.once("error", (err) => callback(err, null));
    })
    .catch((err) => {
      callback(err instanceof Error ? err : new Error(String(err)), null);
    });
};

let cached: Agent | null = null;

/** Lazily-created shared dispatcher pinned to validated IPs. */
export function createPinnedDispatcher(): Agent {
  if (!cached) {
    cached = new Agent({ connect: pinnedConnect });
  }
  return cached;
}
