// ============================================================
// Outbound URL guard (SSRF protection) — pure, unit-testable.
//
// PHASE 3 ADDITION — DNS-rebinding defence. The hostname-level
// checks below (single-label, .local/.internal, literal private IPs)
// can be bypassed when a *public* hostname resolves, at request
// time, to a private address (DNS rebinding / a public name with an
// A record pointing at 10.0.0.1). `resolveAndValidateHost` closes
// that gap: it resolves the hostname to every A/AAAA record and
// refuses the connection unless *all* resolved addresses are public.
// The Integration Hub connectivity test calls it immediately before
// each fetch (and after every redirect hop), so the address is
// re-validated at connection time, not just at save time.
// ============================================================

import dns from 'node:dns';

// ============================================================
// Outbound URL guard (SSRF protection) — pure, unit-testable.
//
// Every request LeadFlow makes to a user-configured endpoint
// (Integration Hub "test connection", future connector calls)
// passes through here first. The threat: an admin pastes — or an
// attacker with settings access plants — a URL that points at the
// server's own internals (127.0.0.1, 169.254.169.254 metadata,
// RFC1918 hosts) so the request is made from inside the network.
//
// Layers (defence in depth, in order of execution):
//   1. this guard — scheme, credentials, port, hostname shape,
//      literal-IP range checks (v4 + v6 + v4-mapped).
//   2. DB CHECK — `base_url ~ '^https://'` on integration_connections.
//   3. fetch with `redirect: 'manual'` — every hop is re-validated
//      here, so a public URL302-ing to 169.254.169.254 is refused.
//   4. timeout + response size cap on the caller side.
//
// Residual risk, documented not hidden: a hostname that *resolves*
// to a private address (DNS rebinding / a public name with an A
// record to 10.0.0.1) is not caught by hostname literal checks
// alone. Mitigations: validate again after DNS resolution in the
// connector layer when it lands, keep the allow-list of approved
// connectors to real third parties, and treat "custom REST
// endpoint" as an owner-only capability (it already is — admin+).
// ============================================================

export type UrlGuardCode =
  'invalid' | 'scheme' | 'credentials' | 'port' | 'hostname' | 'private';

export class UrlGuardError extends Error {
  readonly code: UrlGuardCode;
  constructor(code: UrlGuardCode, message: string) {
    super(message);
    this.name = 'UrlGuardError';
    this.code = code;
  }
}

/** Ports a guarded connection may target. HTTPS only, plus the
 *  common alternate TLS port used by self-hosted services. */
export const ALLOWED_PORTS = new Set(['443', '8443']);

/** Internal-use hostname suffixes that must never be dialled. */
const BLOCKED_HOST_SUFFIXES = ['.local', '.internal', '.intranet', '.lan'];

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return true; // unparseable == blocked
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 — private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 — private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 — private
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 IETF +192.0.2 test nets
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 — CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 — benchmarks
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === '::' || h === '::1') return true; // unspecified + loopback
  if (h.startsWith('fe8')) return true; // fe80::/10 link-local
  if (/^f[cd]/.test(h)) return true; // fc00::/7 unique local
  if (h.startsWith('ff')) return true; // ff00::/8 multicast
  // IPv4-mapped (::ffff:127.0.0.1 or its compressed form
  // ::ffff:7f00:1 — the WHATWG URL parser canonicalises the tail).
  const mapped = /^::ffff:(.+)$/.exec(h);
  if (mapped) {
    const tail = mapped[1];
    if (/^\d+\.\d+\.\d+\.\d+$/.test(tail)) return isBlockedIpv4(tail);
    // Compressed hex form: two 16-bit groups reassembled into 4 bytes.
    const parts = tail.split(':');
    if (parts.length === 2 && parts.every((p) => /^[0-9a-f]+$/i.test(p))) {
      const g0 = parseInt(parts[0], 16);
      const g1 = parseInt(parts[1], 16);
      if (!Number.isNaN(g0) && !Number.isNaN(g1)) {
        const ip = `${(g0 >> 8) & 0xff}.${g0 & 0xff}.${(g1 >> 8) & 0xff}.${g1 & 0xff}`;
        return isBlockedIpv4(ip);
      }
    }
  }
  return false;
}

/**
 * Pure check for a single resolved IP address (as returned by
 * `dns.lookup(..., { all: true })`): true when the address is
 * private / loopback / link-local / multicast / reserved and must
 * never be dialled. Handles IPv4, IPv6, and IPv4-mapped IPv6 forms.
 * Exported for unit testing without touching the network.
 */
export function isBlockedResolvedIp(ip: string): boolean {
  const s = ip.trim();
  if (s.includes(':')) return isBlockedIpv6(s);
  return isBlockedIpv4(s);
}

/**
 * Refuse if any of the resolved addresses is private/reserved.
 * Throws `UrlGuardError('private', ...)` on the first offender.
 */
export function assertSafeResolvedIps(ips: string[]): void {
  for (const ip of ips) {
    if (isBlockedResolvedIp(ip)) {
      throw new UrlGuardError(
        'private',
        `resolved address ${ip} is private or reserved`
      );
    }
  }
}

/**
 * DNS resolution + validation. Resolves `hostname` to *every* A/AAAA
 * record and rejects the connection unless all of them are public.
 * This is the DNS-rebinding defence: a public hostname that resolves
 * to 10.0.0.1 at request time is caught here, before any byte leaves
 * the host.
 *
 * `lookup` is injectable so unit tests can exercise both the blocked
 * and allowed paths without real DNS. Defaults to `dns.promises.lookup`.
 */
export type AddressLookup = (
  hostname: string,
  opts: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

const defaultLookup: AddressLookup = (hostname, opts) =>
  dns.promises.lookup(hostname, opts);

export async function resolveAndValidateHost(
  hostname: string,
  lookup: AddressLookup = defaultLookup
): Promise<void> {
  let addrs: Array<{ address: string; family: number }>;
  try {
    addrs = await lookup(hostname, { all: true });
  } catch {
    throw new UrlGuardError('hostname', `could not resolve ${hostname}`);
  }
  const ips = addrs.map((a) => a.address);
  if (ips.length === 0) {
    throw new UrlGuardError('hostname', `no addresses for ${hostname}`);
  }
  assertSafeResolvedIps(ips);
}

/**
 * Parse and validate an outbound URL. Returns the `URL` on
 * success; throws `UrlGuardError` otherwise. Callers must treat
 * the thrown error as "refuse the request" — never retry with a
 * modified URL of their own.
 */
export function assertSafeOutboundUrl(raw: string): URL {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) {
    throw new UrlGuardError('invalid', 'URL is empty or too long');
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlGuardError('invalid', 'URL could not be parsed');
  }

  if (url.protocol !== 'https:') {
    throw new UrlGuardError('scheme', 'only https:// URLs are allowed');
  }
  if (url.username || url.password) {
    throw new UrlGuardError(
      'credentials',
      'URLs with embedded credentials are not allowed'
    );
  }

  // `new URL` normalises away :443, so an explicit non-default port
  // is the only way url.port is populated.
  if (url.port && !ALLOWED_PORTS.has(url.port)) {
    throw new UrlGuardError('port', `port ${url.port} is not allowed`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (!host) {
    throw new UrlGuardError('hostname', 'URL has no host');
  }

  // Literal IPv6 (URLs present these bracketed; hostname stripped
  // above). Check this BEFORE the single-label rule below, because an
  // IPv6 literal like `fe80::1` contains no dot and must not be
  // mistaken for a local single-label name.
  if (host.includes(':')) {
    if (isBlockedIpv6(host)) {
      throw new UrlGuardError(
        'private',
        'private or reserved IP addresses are not allowed'
      );
    }
    return url;
  }

  // Single-label hostnames (no dot) only resolve on local search
  // domains — treat as internal.
  if (!host.includes('.') && host !== 'localhost') {
    throw new UrlGuardError(
      'hostname',
      'single-label hostnames are not allowed'
    );
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new UrlGuardError('private', 'localhost is not allowed');
  }
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (host.endsWith(suffix)) {
      throw new UrlGuardError('private', `${suffix} hostnames are not allowed`);
    }
  }

  // Literal IPv4 (dotted quad) — reject private / reserved ranges.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (isBlockedIpv4(host)) {
      throw new UrlGuardError(
        'private',
        'private or reserved IP addresses are not allowed'
      );
    }
    return url;
  }

  // Public-looking hostname: accepted at this layer (see DNS note).
  return url;
}

/** Non-throwing variant for UI hints / validation messages. */
export function isSafeOutboundUrl(raw: string): boolean {
  try {
    assertSafeOutboundUrl(raw);
    return true;
  } catch {
    return false;
  }
}
