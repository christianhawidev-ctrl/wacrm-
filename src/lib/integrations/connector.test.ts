import { describe, expect, it } from "vitest";
import { Agent } from "undici";
import {
  createPinnedDispatcher,
  pinnedConnect,
  resolvePublicAddresses,
} from "./connector";

// IP literals resolve locally without a DNS query, so these tests are
// deterministic and need no network. They prove the pinning layer
// refuses private/loopback/metadata addresses before any socket is
// opened (the DNS-rebinding / TOCTOU closure).

describe("resolvePublicAddresses", () => {
  it("resolves a public IP literal", async () => {
    await expect(resolvePublicAddresses("8.8.8.8")).resolves.toEqual([
      "8.8.8.8",
    ]);
  });

  it("rejects private IPv4", async () => {
    await expect(resolvePublicAddresses("10.0.0.1")).rejects.toThrow();
  });

  it("rejects loopback and link-local", async () => {
    await expect(resolvePublicAddresses("127.0.0.1")).rejects.toThrow();
    await expect(
      resolvePublicAddresses("169.254.169.254"),
    ).rejects.toThrow();
    await expect(resolvePublicAddresses("::1")).rejects.toThrow();
  });
});

describe("pinnedConnect (undici connector)", () => {
  it("returns an Agent from createPinnedDispatcher", () => {
    expect(createPinnedDispatcher()).toBeInstanceOf(Agent);
  });

  it("calls back with an error for a private hostname (no socket opened)", async () => {
    await new Promise<void>((done) => {
      pinnedConnect(
        // undici passes these fields; cast keeps the test focused.
        { hostname: "10.0.0.1", port: 443, servername: "10.0.0.1" } as never,
        (...args: unknown[]) => {
          const err = args[0] as Error | null;
          expect(err).toBeTruthy();
          done();
        },
      );
    });
  });

  it("calls back with an error for cloud metadata (169.254.169.254)", async () => {
    await new Promise<void>((done) => {
      pinnedConnect(
        { hostname: "169.254.169.254", port: 443, servername: "169.254.169.254" } as never,
        (...args: unknown[]) => {
          const err = args[0] as Error | null;
          expect(err).toBeTruthy();
          done();
        },
      );
    });
  });
});
