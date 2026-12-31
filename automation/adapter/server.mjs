import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { MAX_BODY, sign, verify, TransportError } from "./transport.mjs";

const templates = [
  "created",
  "approved",
  "declined",
  "cancelled",
  "expired",
  "returned",
];
const kinds = templates.map((template) =>
  template === "returned" ? "loan.returned" : `request.${template}`,
);
const operations = {
  notification: "/automation/v1/notifications/deliver",
  page: "/automation/v1/overdue/page",
  reminder: "/automation/v1/reminders/deliver",
  finish: "/automation/v1/runs/finish",
  error: "/automation/v1/errors",
};
const text = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= 100;
const identifier = (value) => text(value) && /^[a-zA-Z0-9_-]+$/.test(value);
const day = (value) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
function shape(data, keys) {
  return (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    data.v === 1 &&
    Object.keys(data).sort().join() === ["v", ...keys].sort().join()
  );
}
export function validate(operation, data) {
  if (operation === "event")
    return (
      shape(data, ["eventId", "kind"]) &&
      identifier(data.eventId) &&
      kinds.includes(data.kind)
    );
  if (operation === "notification")
    return (
      shape(data, ["eventId", "template"]) &&
      identifier(data.eventId) &&
      templates.includes(data.template)
    );
  if (operation === "page")
    return (
      shape(data, ["cursor", "limit"]) &&
      (data.cursor === null || identifier(data.cursor)) &&
      Number.isInteger(data.limit) &&
      data.limit >= 1 &&
      data.limit <= 50
    );
  if (operation === "reminder")
    return (
      shape(data, ["ref", "boardDate", "template"]) &&
      identifier(data.ref) &&
      day(data.boardDate) &&
      data.template === "overdue"
    );
  if (operation === "error")
    return (
      shape(data, ["execution", "operation", "code"]) &&
      identifier(data.execution) &&
      ["notification", "overdue", "unknown"].includes(data.operation) &&
      ["WORKFLOW_FAILED", "PERMANENT_ITEM_FAILURE"].includes(data.code)
    );
  if (operation === "finish")
    return (
      shape(data, [
        "key",
        "day",
        "startedAt",
        "pages",
        "eligible",
        "delivered",
        "skipped",
        "failed",
      ]) &&
      identifier(data.key) &&
      day(data.day) &&
      count(data.startedAt) &&
      [
        data.pages,
        data.eligible,
        data.delivered,
        data.skipped,
        data.failed,
      ].every(count) &&
      data.eligible === data.delivered + data.skipped + data.failed
    );
  return false;
}

export function replayStore(path) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS nonces (key TEXT PRIMARY KEY, expires INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS expiry ON nonces(expires);",
  );
  const insert = db.prepare(
    "INSERT OR IGNORE INTO nonces(key,expires) VALUES (?,?)",
  );
  const purge = db.prepare(
    "DELETE FROM nonces WHERE key IN (SELECT key FROM nonces WHERE expires < ? LIMIT 100)",
  );
  return {
    claim(key, now = Date.now()) {
      purge.run(now);
      return insert.run(key, now + 11 * 60000).changes === 1;
    },
    close: () => db.close(),
  };
}
function authorized(actual, expected) {
  if (typeof actual !== "string" || actual.length !== expected.length)
    return false;
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function response(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(data));
}
async function body(req) {
  const seen = new Set();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i].toLowerCase();
    if (
      seen.has(name) &&
      (name.startsWith("x-ll-") ||
        ["content-type", "content-length", "content-encoding"].includes(name))
    )
      throw new TransportError(400, "INVALID_HEADERS");
    seen.add(name);
  }
  if (
    req.headers["content-encoding"] ||
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
      req.headers["content-type"] ?? "",
    )
  )
    throw new TransportError(400, "INVALID_REQUEST");
  if (Number(req.headers["content-length"] ?? 0) > MAX_BODY)
    throw new TransportError(413, "BODY_TOO_LARGE");
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_BODY) {
      req.resume();
      throw new TransportError(413, "BODY_TOO_LARGE");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function parse(bytes) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new TransportError(422, "INVALID_PAYLOAD");
  }
}
async function json(res) {
  const reader = res.body?.getReader();
  if (!reader) throw new TransportError(502, "INVALID_UPSTREAM_RESPONSE");
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BODY) {
      await reader.cancel();
      throw new TransportError(502, "INVALID_UPSTREAM_RESPONSE");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TransportError(502, "INVALID_UPSTREAM_RESPONSE");
  }
}

export function adapter(config, { fetch: send = fetch, replay } = {}) {
  const store =
    replay ??
    (config.role === "verifier" ? replayStore(config.replayPath) : undefined);
  const server = createServer(async (req, res) => {
    try {
      // Docker health checks only. Public tunnel requests can reach only the signed event route.
      if (
        req.url === "/healthz" &&
        req.method === "GET" &&
        !req.headers["cf-connecting-ip"]
      )
        return response(res, 200, { status: "ok" });
      const operation = req.url?.startsWith("/operations/")
        ? req.url.slice("/operations/".length)
        : "";
      const validPath =
        config.role === "verifier"
          ? req.url === "/v1/events"
          : Object.hasOwn(operations, operation);
      if (!validPath) throw new TransportError(404, "NOT_FOUND");
      if (req.method !== "POST")
        throw new TransportError(405, "METHOD_NOT_ALLOWED");
      if (
        config.role === "signer" &&
        !authorized(req.headers["x-ll-signer-token"], config.privateToken)
      )
        throw new TransportError(401, "AUTHENTICATION_FAILED");
      const bytes = await body(req);
      if (config.role === "verifier") {
        const nonce = await verify(
          "/v1/events",
          bytes,
          new Headers(req.headers),
          { [config.keyId]: config.key },
        );
        if (!store.claim(nonce)) throw new TransportError(409, "REPLAY");
        const data = parse(bytes);
        if (!validate("event", data))
          throw new TransportError(422, "INVALID_PAYLOAD");
        const upstream = await send(config.webhook, {
          method: "POST",
          body: bytes,
          headers: {
            "content-type": "application/json",
            "x-ll-webhook-token": config.privateToken,
          },
          redirect: "error",
          signal: AbortSignal.timeout(9000),
        });
        if (!upstream.ok)
          throw new TransportError(
            upstream.status >= 500 || upstream.status === 404 ? 503 : 502,
            "WORKFLOW_UNAVAILABLE",
          );
        const result = await json(upstream);
        if (
          result.eventId !== data.eventId ||
          result.result !== "delivered" ||
          !text(result.receipt)
        )
          throw new TransportError(502, "INVALID_WORKFLOW_RECEIPT");
        return response(res, 200, {
          v: 1,
          eventId: result.eventId,
          result: result.result,
          receipt: result.receipt,
        });
      }
      const data = parse(bytes);
      if (!validate(operation, data))
        throw new TransportError(422, "INVALID_PAYLOAD");
      const path = operations[operation];
      const headers = await sign(path, bytes, config.keyId, config.key);
      const upstream = await send(config.convexOrigin + path, {
        method: "POST",
        body: bytes,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok)
        throw new TransportError(
          upstream.status === 429
            ? 429
            : upstream.status >= 500
              ? 503
              : upstream.status,
          "DELIVERY_REJECTED",
        );
      return response(res, 200, await json(upstream));
    } catch (error) {
      const safe =
        error instanceof TransportError
          ? error
          : new TransportError(503, "UPSTREAM_UNAVAILABLE");
      response(res, safe.status, { error: safe.code });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.on("close", () => store?.close());
  return server;
}
export function configuration(env) {
  const role = env.ADAPTER_ROLE;
  if (!["verifier", "signer"].includes(role))
    throw new Error("Set ADAPTER_ROLE to verifier or signer.");
  const keyId = env[role === "verifier" ? "OUTBOUND_KEY_ID" : "INBOUND_KEY_ID"];
  const key =
    env[role === "verifier" ? "OUTBOUND_HMAC_KEY" : "INBOUND_HMAC_KEY"];
  const privateToken =
    env[role === "verifier" ? "WEBHOOK_SHARED_TOKEN" : "SIGNER_SHARED_TOKEN"];
  if (
    !/^[\w-]{1,64}$/.test(keyId ?? "") ||
    !key ||
    key.length < 32 ||
    !privateToken ||
    privateToken.length < 32
  )
    throw new Error("Missing adapter credentials.");
  const convexOrigin = env.CONVEX_SITE_URL;
  if (
    role === "signer" &&
    (!convexOrigin ||
      !/^https:\/\/[a-z0-9-]+\.convex\.site$/.test(convexOrigin))
  )
    throw new Error(
      "Set CONVEX_SITE_URL to the fixed HTTPS deployment origin.",
    );
  return {
    role,
    keyId,
    key,
    privateToken,
    convexOrigin,
    webhook: "http://n8n:5678/webhook/lendloop-events",
    replayPath: "/data/nonces.sqlite",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = configuration(process.env);
  const server = adapter(config);
  server.listen(8787, "0.0.0.0", () =>
    console.log(`LendLoop ${config.role} ready`),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => server.close(() => process.exit(0)));
}
