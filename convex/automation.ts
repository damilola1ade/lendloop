import { v } from "convex/values";
import {
  internalMutation,
  internalAction,
  internalQuery,
  env,
} from "./_generated/server";
import { kind } from "./schema";
import { internal } from "./_generated/api";
import { boardDay, eventTemplates, retryDelay } from "../shared/domain";
import { sign } from "../shared/transport";
import { fail } from "./lib/auth";
import type { Id } from "./_generated/dataModel";
import { enqueueEmail } from './emailJobs';
async function postEvent(event: {
  eventId: Id<"outbox">;
  kind: keyof typeof eventTemplates;
}): Promise<Response> {
  const url = env.N8N_EVENTS_URL;
  if (!url) throw new Error("CONFIG_MISSING");
  const target = new URL(url);
  if (
    target.pathname !== "/v1/events" ||
    target.search ||
    target.protocol !== "https:"
  )
    throw new Error("CONFIG_MISSING");
  const body = new TextEncoder().encode(
    JSON.stringify({ v: 1 as const, eventId: event.eventId, kind: event.kind }),
  );
  const headers = await sign(
    "/v1/events",
    body,
    env.OUTBOUND_KEY_ID || "",
    env.OUTBOUND_HMAC_KEY || "",
  );
  return fetch(target, {
    method: "POST",
    body,
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
}

export const claimNonce = internalMutation({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, { key }) => {
    const prior = await ctx.db
      .query("serviceReceipts")
      .withIndex("key", (q) => q.eq("key", key))
      .unique();
    if (prior) fail("REPLAY");
    await ctx.db.insert("serviceReceipts", {
      key,
      expiresAt: Date.now() + 11 * 60000,
    });
    return null;
  },
});
export const lease = internalMutation({
  args: { eventId: v.id("outbox") },
  returns: v.union(v.null(), v.object({ eventId: v.id("outbox"), kind })),
  handler: async (ctx, { eventId }) => {
    const e = await ctx.db.get(eventId);
    if (
      !e ||
      e.state === "delivered" ||
      e.state === "failed" ||
      e.nextAttemptAt > Date.now() ||
      (e.state === "leased" && (e.leaseUntil ?? 0) > Date.now())
    )
      return null;
    if (e.attempt >= 6) {
      await ctx.db.patch(e._id, {
        state: "failed",
        lastErrorCode: "RETRY_EXHAUSTED",
      });
      return null;
    }
    // A later transition waits for earlier receipts, bounded by reconciliation.
    const previous = (
      await ctx.db
        .query("outbox")
        .withIndex("loanRevision", (q) =>
          q.eq("loanId", e.loanId).lt("revision", e.revision),
        )
        .take(32)
    ).find((item) => item.state === "queued" || item.state === "leased");
    if (previous) {
      await ctx.db.patch(e._id, { nextAttemptAt: Date.now() + 10000 });
      return null;
    }
    await ctx.db.patch(e._id, {
      state: "leased",
      attempt: e.attempt + 1,
      leaseUntil: Date.now() + 30000,
    });
    return { eventId: e._id, kind: e.kind };
  },
});
export const dispatch = internalAction({
  args: { eventId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { eventId }): Promise<null> => {
    const e = await ctx.runMutation(internal.automation.lease, { eventId });
    if (!e) return null;
    let code = "NETWORK_ERROR",
      retryAfter = 0,
      permanent = false;
    try {
      const response = await postEvent(e);
      if (!response.ok) {
        code =
          response.status === 429
            ? "RATE_LIMITED"
            : response.status >= 500
              ? "UPSTREAM_UNAVAILABLE"
              : "UPSTREAM_REJECTED";
        permanent =
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== 429 &&
          response.status !== 409;
        retryAfter = Math.min(
          7200000,
          Math.max(0, Number(response.headers.get("retry-after") || 0) * 1000),
        );
      } else code = "AWAITING_RECEIPT";
    } catch {
      code = "TRANSPORT_UNAVAILABLE";
    }
    await ctx.runMutation(internal.automation.dispatchResult, {
      eventId,
      code,
      permanent,
      retryAfter,
    });
    return null;
  },
});
export const dispatchResult = internalMutation({
  args: {
    eventId: v.id("outbox"),
    code: v.string(),
    permanent: v.boolean(),
    retryAfter: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const e = await ctx.db.get(args.eventId);
    if (!e || e.state === "delivered") return null;
    const failed = args.permanent || e.attempt >= 6;
    await ctx.db.patch(e._id, {
      state: failed ? "failed" : "queued",
      leaseUntil: undefined,
      lastErrorCode: args.code,
      nextAttemptAt: Date.now() + retryDelay(e.attempt - 1, args.retryAfter),
    });
    const a = await ctx.db
      .query("activity")
      .withIndex("event", (q) => q.eq("eventId", e._id))
      .unique();
    if (a)
      await ctx.db.patch(a._id, {
        state: failed ? "Delivery failed" : "Retrying",
      });
    if (failed)
      await ctx.db.insert("operations", {
        code: args.code,
        operation: "notification",
        resolved: false,
      });
    return null;
  },
});
export const deliver = internalMutation({
  args: { eventId: v.id("outbox"), template: v.string() },
  returns: v.object({
    v: v.literal(1),
    eventId: v.id("outbox"),
    result: v.literal("delivered"),
    receipt: v.string(),
  }),
  handler: async (ctx, args) => {
    const e = await ctx.db.get(args.eventId);
    if (!e || eventTemplates[e.kind] !== args.template) fail("INVALID_EVENT");
    const key = `event:${e._id}`;
    const old = await ctx.db
      .query("deliveries")
      .withIndex("key", (q) => q.eq("key", key))
      .unique();
    if (old)
      return {
        v: 1 as const,
        eventId: e._id,
        result: "delivered" as const,
        receipt: old.receipt,
      };
    const receipt = crypto.randomUUID();
    const deliveryId = await ctx.db.insert("deliveries", {
      key,
      loanId: e.loanId,
      recipientId: e.recipientId,
      kind: e.kind,
      receipt,
      sentAt: Date.now(),
    });
    await enqueueEmail(ctx, deliveryId);
    await ctx.db.patch(e._id, {
      state: "delivered",
      leaseUntil: undefined,
      lastErrorCode: undefined,
    });
    const a = await ctx.db
      .query("activity")
      .withIndex("event", (q) => q.eq("eventId", e._id))
      .unique();
    if (a) await ctx.db.patch(a._id, { state: "Delivered" });
    return {
      v: 1 as const,
      eventId: e._id,
      result: "delivered" as const,
      receipt,
    };
  },
});
export const overduePage = internalMutation({
  args: { cursor: v.union(v.null(), v.string()), limit: v.number() },
  returns: v.object({
    v: v.literal(1),
    boardDate: v.string(),
    items: v.array(v.object({ ref: v.id("reminderRefs") })),
    nextCursor: v.union(v.null(), v.id("servicePages")),
  }),
  handler: async (ctx, args) => {
    const day = boardDay();
    let cursor: string | null = null;
    if (args.cursor) {
      const id = ctx.db.normalizeId("servicePages", args.cursor);
      if (!id) fail("INVALID_CURSOR");
      const page = await ctx.db.get(id);
      if (!page || page.day !== day) fail("STALE_CURSOR");
      cursor = page.cursor;
    }
    const page = await ctx.db
      .query("loans")
      .withIndex("due", (q) => q.eq("status", "approved").lt("end", day))
      .paginate({ cursor, numItems: Math.max(1, Math.min(50, args.limit)) });
    const items = [];
    for (const l of page.page) {
      if (
        await ctx.db
          .query("deliveries")
          .withIndex("key", (q) => q.eq("key", `reminder:${l._id}:${day}`))
          .unique()
      )
        continue;
      const ref = await ctx.db
        .query("reminderRefs")
        .withIndex("loanDay", (q) => q.eq("loanId", l._id).eq("day", day))
        .unique();
      items.push({
        ref: ref
          ? ref._id
          : await ctx.db.insert("reminderRefs", { loanId: l._id, day }),
      });
    }
    const nextCursor = page.isDone
      ? null
      : await ctx.db.insert("servicePages", {
          day,
          cursor: page.continueCursor,
        });
    return { v: 1 as const, boardDate: day, items, nextCursor };
  },
});
export const remind = internalMutation({
  args: {
    ref: v.id("reminderRefs"),
    boardDate: v.string(),
    template: v.literal("overdue"),
  },
  returns: v.union(
    v.object({
      v: v.literal(1),
      ref: v.id("reminderRefs"),
      result: v.union(v.literal("delivered"), v.literal("already_delivered")),
      receipt: v.string(),
    }),
    v.object({
      v: v.literal(1),
      ref: v.id("reminderRefs"),
      result: v.union(
        v.literal("skipped_returned"),
        v.literal("skipped_ineligible"),
        v.literal("skipped_stale_day"),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const ref = await ctx.db.get(args.ref);
    if (!ref || ref.day !== args.boardDate) fail("INVALID_REFERENCE");
    const key = `reminder:${ref.loanId}:${ref.day}`;
    const old = await ctx.db
      .query("deliveries")
      .withIndex("key", (q) => q.eq("key", key))
      .unique();
    if (old)
      return {
        v: 1 as const,
        ref: args.ref,
        result: "already_delivered" as const,
        receipt: old.receipt,
      };
    if (boardDay() !== ref.day)
      return {
        v: 1 as const,
        ref: args.ref,
        result: "skipped_stale_day" as const,
      };
    const l = await ctx.db.get(ref.loanId);
    if (!l || l.status !== "approved" || l.end >= ref.day)
      return {
        v: 1 as const,
        ref: args.ref,
        result:
          l?.status === "returned"
            ? ("skipped_returned" as const)
            : ("skipped_ineligible" as const),
      };
    const receipt = crypto.randomUUID();
    const deliveryId = await ctx.db.insert("deliveries", {
      key,
      loanId: l._id,
      recipientId: l.borrowerId,
      kind: "overdue",
      receipt,
      sentAt: Date.now(),
    });
    await enqueueEmail(ctx, deliveryId);
    await ctx.db.insert("activity", {
      loanId: l._id,
      kind: "overdue",
      revision: l.revision,
      state: "Reminder sent",
    });
    return {
      v: 1 as const,
      ref: args.ref,
      result: "delivered" as const,
      receipt,
    };
  },
});
export const finish = internalMutation({
  args: {
    key: v.string(),
    day: v.string(),
    startedAt: v.number(),
    pages: v.number(),
    eligible: v.number(),
    delivered: v.number(),
    skipped: v.number(),
    failed: v.number(),
  },
  returns: v.object({ result: v.literal("recorded") }),
  handler: async (ctx, args) => {
    if (
      !/^[\w-]{8,100}$/.test(args.key) ||
      [
        args.pages,
        args.eligible,
        args.delivered,
        args.skipped,
        args.failed,
      ].some((n) => !Number.isSafeInteger(n) || n < 0) ||
      args.eligible !== args.delivered + args.skipped + args.failed
    )
      fail("INVALID_SUMMARY");
    const old = await ctx.db
      .query("runs")
      .withIndex("key", (q) => q.eq("key", args.key))
      .unique();
    if (old) return { result: "recorded" as const };
    await ctx.db.insert("runs", args);
    if (args.failed)
      await ctx.db.insert("operations", {
        code: "REMINDER_ITEMS_FAILED",
        operation: "overdue",
        resolved: false,
      });
    return { result: "recorded" as const };
  },
});
export const report = internalMutation({
  args: {
    execution: v.string(),
    operation: v.union(
      v.literal("notification"),
      v.literal("overdue"),
      v.literal("unknown"),
    ),
    code: v.union(
      v.literal("WORKFLOW_FAILED"),
      v.literal("PERMANENT_ITEM_FAILURE"),
    ),
  },
  returns: v.object({ result: v.literal("recorded") }),
  handler: async (ctx, args) => {
    await ctx.db.insert("operations", {
      ...args,
      execution: args.execution.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100),
      resolved: false,
    });
    return { result: "recorded" as const };
  },
});
export const replay = internalMutation({
  args: { eventId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const e = await ctx.db.get(eventId);
    if (!e || e.state === "delivered") return null;
    await ctx.db.patch(e._id, {
      state: "queued",
      attempt: 0,
      nextAttemptAt: Date.now(),
      leaseUntil: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.automation.dispatch, { eventId });
    await ctx.db.insert("audit", {
      actor: "operator",
      target: eventId,
      before: e.state,
      after: "queued",
      reason: "REPLAY",
    });
    return null;
  },
});
// An ID brand cast is never used to authorize; internal HTTP normalizes each locator.
export type EventId = Id<"outbox">;

// Operator-only connectivity check: reuses an already delivered event and its stable receipt.
export const deliveryForConnectionCheck = internalQuery({
  args: {},
  returns: v.union(v.null(), v.object({ eventId: v.id("outbox"), kind })),
  handler: async (ctx) => {
    const event = await ctx.db
      .query("outbox")
      .withIndex("due", (q) => q.eq("state", "delivered"))
      .order("desc")
      .first();
    return event ? { eventId: event._id, kind: event.kind } : null;
  },
});
export const checkConnection = internalAction({
  args: {},
  returns: v.object({ connected: v.boolean() }),
  handler: async (ctx): Promise<{ connected: boolean }> => {
    const event = await ctx.runQuery(
      internal.automation.deliveryForConnectionCheck,
      {},
    );
    if (!event) return { connected: false };
    try {
      const response = await postEvent(event);
      if (!response.ok) return { connected: false };
      const receipt = await response.json();
      return {
        connected:
          receipt.eventId === event.eventId &&
          receipt.result === "delivered" &&
          typeof receipt.receipt === "string",
      };
    } catch {
      return { connected: false };
    }
  },
});
