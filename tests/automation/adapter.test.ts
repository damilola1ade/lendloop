import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adapter,
  configuration,
  replayStore,
  validate,
} from "../../automation/adapter/server.mjs";
import { sign, verify } from "../../shared/transport";
import type { Server } from "node:http";
const key = "test-only-key-with-at-least-32-characters";
const token = "test-only-private-token-with-32-characters";
const servers: Server[] = [];
async function start(config: object, options: object) {
  const server = adapter(config, options);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No test port");
  return `http://127.0.0.1:${address.port}`;
}
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});
const verifier = {
  role: "verifier",
  keyId: "outbound",
  key,
  privateToken: token,
  webhook: "http://n8n:5678/webhook/lendloop-events",
  replayPath: ":memory:",
};
const signer = {
  role: "signer",
  keyId: "inbound",
  key,
  privateToken: token,
  convexOrigin: "https://test.convex.site",
};
const event = { v: 1, eventId: "opaque-event", kind: "request.created" };
const bytes = () => new TextEncoder().encode(JSON.stringify(event));
describe("automation boundary", () => {
  it("verifies raw requests, denies replays and permits freshly signed business retries", async () => {
    const send = vi.fn(async (_url, options) => {
      expect(options.headers["x-ll-webhook-token"]).toBe(token);
      expect(options.redirect).toBe("error");
      return Response.json({
        v: 1,
        eventId: event.eventId,
        result: "delivered",
        receipt: "stable-receipt",
      });
    });
    const url = await start(verifier, { fetch: send });
    const headers = await sign("/v1/events", bytes(), "outbound", key);
    const first = await fetch(url + "/v1/events", {
      method: "POST",
      body: bytes(),
      headers,
    });
    expect(first.status).toBe(200);
    expect((await first.json()).receipt).toBe("stable-receipt");
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: bytes(),
          headers,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: bytes(),
          headers: await sign("/v1/events", bytes(), "outbound", key),
        })
      ).status,
    ).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("fails closed for unsigned, modified, oversized, compressed and unknown-path requests", async () => {
    const send = vi.fn();
    const url = await start(verifier, { fetch: send });
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: bytes(),
          headers: { "content-type": "application/json" },
        })
      ).status,
    ).toBe(401);
    const headers = await sign("/v1/events", bytes(), "outbound", key);
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: JSON.stringify({ ...event, eventId: "altered" }),
          headers,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: "x".repeat(32769),
          headers,
        })
      ).status,
    ).toBe(413);
    expect(
      (
        await fetch(url + "/v1/events", {
          method: "POST",
          body: bytes(),
          headers: { ...headers, "content-encoding": "gzip" },
        })
      ).status,
    ).toBe(400);
    expect((await fetch(url + "/editor")).status).toBe(404);
    expect(
      (
        await fetch(url + "/healthz", {
          headers: { "cf-connecting-ip": "test" },
        })
      ).status,
    ).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });
  it("signs only allowlisted operations and never forwards a caller-selected destination", async () => {
    const payload = { v: 1, eventId: "opaque-event", template: "created" };
    const send = vi.fn(async (url, options) => {
      expect(url).toBe(
        "https://test.convex.site/automation/v1/notifications/deliver",
      );
      await expect(
        verify(
          "/automation/v1/notifications/deliver",
          options.body,
          new Headers(options.headers),
          { inbound: key },
        ),
      ).resolves.toMatch(/^inbound:/);
      expect(JSON.parse(new TextDecoder().decode(options.body))).toEqual(
        payload,
      );
      return Response.json({
        v: 1,
        eventId: payload.eventId,
        result: "delivered",
        receipt: "receipt",
      });
    });
    const url = await start(signer, { fetch: send });
    const headers = {
      "content-type": "application/json",
      "x-ll-signer-token": token,
    };
    expect(
      (
        await fetch(url + "/operations/notification", {
          method: "POST",
          body: JSON.stringify(payload),
          headers,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(url + "/operations/notification", {
          method: "POST",
          body: JSON.stringify({ ...payload, url: "https://attacker.test" }),
          headers,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await fetch(url + "/operations/arbitrary", {
          method: "POST",
          body: "{}",
          headers,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(url + "/operations/notification", {
          method: "POST",
          body: JSON.stringify(payload),
          headers: { ...headers, "x-ll-signer-token": "wrong" },
        })
      ).status,
    ).toBe(401);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("persists replay claims across adapter restarts", () => {
    const dir = mkdtempSync(join(tmpdir(), "lendloop-replay-"));
    try {
      const path = join(dir, "nonce.sqlite");
      const first = replayStore(path);
      expect(first.claim("outbound:nonce", 0)).toBe(true);
      first.close();
      const restarted = replayStore(path);
      expect(restarted.claim("outbound:nonce", 100)).toBe(false);
      expect(restarted.claim("outbound:nonce", 12 * 60000)).toBe(true);
      restarted.close();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it("rejects missing configuration, insecure targets and inconsistent summaries", () => {
    expect(() => configuration({ ADAPTER_ROLE: "signer" })).toThrow();
    expect(() =>
      configuration({
        ADAPTER_ROLE: "signer",
        INBOUND_KEY_ID: "inbound",
        INBOUND_HMAC_KEY: key,
        SIGNER_SHARED_TOKEN: token,
        CONVEX_SITE_URL: "http://localhost",
      }),
    ).toThrow();
    expect(
      validate("finish", {
        v: 1,
        key: "run-12345",
        day: "2026-12-31",
        startedAt: 1,
        pages: 1,
        eligible: 1,
        delivered: 0,
        skipped: 0,
        failed: 0,
      }),
    ).toBe(false);
  });
});
