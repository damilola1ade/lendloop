import { env } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { boardDay, type Status, type EventKind } from "../../shared/domain";
import { internal } from "../_generated/api";
import { fail, person } from "./auth";
export async function clock(ctx: QueryCtx) {
  const row = await ctx.db
    .query("boardClock")
    .withIndex("key", (q) => q.eq("key", "board"))
    .unique();
  return {
    day: row?.day ?? boardDay(),
    zone: env.BOARD_TIMEZONE || "UTC",
    revision: row?.day,
  };
}
export async function approved(ctx: QueryCtx, toolId: Id<"tools">) {
  return ctx.db
    .query("loans")
    .withIndex("tool", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(128);
}
export async function availability(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today = boardDay(),
) {
  const loans = await approved(ctx, toolId);
  const current = loans.find((l) => l.start <= today);
  return current ? (current.end < today ? "Overdue" : "On loan") : "Available";
}
export async function toolProjection(
  ctx: QueryCtx,
  t: Doc<"tools">,
  actor: Id<"users">,
) {
  const owner = await ctx.db.get(t.ownerId);
  if (!owner) fail("NOT_FOUND");
  return {
    id: t._id,
    name: t.name,
    category: t.category,
    condition: t.condition,
    description: t.description,
    revision: t.revision,
    owner: person(owner),
    own: t.ownerId === actor,
    status: await availability(ctx, t._id),
  };
}
export async function event(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  kind: EventKind,
  reason?: string,
) {
  const recipientId =
    kind === "request.created" || kind === "request.cancelled"
      ? loan.lenderId
      : loan.borrowerId;
  const id = await ctx.db.insert("outbox", {
    loanId: loan._id,
    recipientId,
    kind,
    revision: loan.revision,
    state: "queued",
    attempt: 0,
    nextAttemptAt: Date.now(),
  });
  await ctx.db.insert("activity", {
    loanId: loan._id,
    kind,
    revision: loan.revision,
    state:
      env.AUTOMATION_ENABLED === "true"
        ? "Queued"
        : "Automation not configured",
    eventId: id,
    ...(reason ? { reason } : {}),
  });
  if (env.AUTOMATION_ENABLED === "true")
    await ctx.scheduler.runAfter(0, internal.automation.dispatch, {
      eventId: id,
    });
  return id;
}
export async function transition(
  ctx: MutationCtx,
  l: Doc<"loans">,
  status: Status,
  reason?: string,
) {
  const revision = l.revision + 1;
  await ctx.db.patch(l._id, {
    status,
    revision,
    updatedAt: Date.now(),
    ...(reason ? { reason } : {}),
    ...(status === "returned" ? { returnedAt: Date.now() } : {}),
  });
  if (
    l.status === "approved" &&
    (status === "returned" || status === "cancelled")
  ) {
    for (const r of await ctx.db
      .query("reservations")
      .withIndex("loan", (q) => q.eq("loanId", l._id))
      .take(14))
      await ctx.db.delete(r._id);
    const t = await ctx.db.get(l.toolId);
    if (t)
      await ctx.db.patch(t._id, { scheduleRevision: t.scheduleRevision + 1 });
  }
  const kind: EventKind =
    status === "returned"
      ? "loan.returned"
      : (`request.${status}` as EventKind);
  await event(ctx, { ...l, status, revision }, kind, reason);
}
export async function loanProjection(
  ctx: QueryCtx,
  l: Doc<"loans">,
  actor: Id<"users">,
) {
  const lender = await ctx.db.get(l.lenderId),
    borrower = await ctx.db.get(l.borrowerId);
  if (!lender || !borrower) fail("NOT_FOUND");
  const activity = await ctx.db
    .query("activity")
    .withIndex("loan", (q) => q.eq("loanId", l._id))
    .order("desc")
    .take(20);
  const notifications = (
    await ctx.db
      .query("deliveries")
      .withIndex("loan", (q) => q.eq("loanId", l._id))
      .order("desc")
      .take(20)
  )
    .filter((n) => n.recipientId === actor)
    .map((n) => ({ kind: n.kind, sentAt: n.sentAt }));
  const handoffWarning =
    l.status === "approved" &&
    l.start > boardDay() &&
    (await approved(ctx, l.toolId)).some(
      (other) => other._id !== l._id && other.end < boardDay(),
    );
  return {
    submittedAt: l._creationTime,
    handoffWarning,
    id: l._id,
    toolId: l.toolId,
    title: l.title,
    category: l.category,
    start: l.start,
    end: l.end,
    status: l.status,
    revision: l.revision,
    reason: l.reason ?? null,
    lender: person(lender),
    borrower: person(borrower),
    activity: activity.map((a) => ({
      kind: a.kind,
      state: a.state,
      at: a._creationTime,
      reason: a.reason ?? null,
    })),
    notifications,
  };
}
