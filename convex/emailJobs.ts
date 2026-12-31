import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  env,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { boardDay } from "../shared/domain";

export const connectionIdentity = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) =>
    (await ctx.db.query("users").withIndex("identity").first())?.identity ??
    null,
});

export async function enqueueEmail(
  ctx: MutationCtx,
  deliveryId: Id<"deliveries">,
) {
  if (env.EMAIL_ENABLED !== "true") return;
  const old = await ctx.db
    .query("emailJobs")
    .withIndex("delivery", (q) => q.eq("deliveryId", deliveryId))
    .unique();
  if (old) return;
  const jobId = await ctx.db.insert("emailJobs", {
    deliveryId,
    state: "queued",
    attempt: 0,
  });
  await ctx.scheduler.runAfter(0, internal.email.send, { jobId });
}

export const claim = internalMutation({
  args: { jobId: v.id("emailJobs") },
  returns: v.union(
    v.null(),
    v.object({
      token: v.string(),
      identity: v.string(),
      kind: v.string(),
      title: v.string(),
      start: v.string(),
      end: v.string(),
    }),
  ),
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get("emailJobs", jobId);
    if (!job || job.state !== "queued" || env.EMAIL_ENABLED !== "true")
      return null;
    const delivery = await ctx.db.get("deliveries", job.deliveryId);
    const loan = delivery && (await ctx.db.get("loans", delivery.loanId));
    const recipient =
      delivery && (await ctx.db.get("users", delivery.recipientId));
    // A queued overdue email is suppressed if the physical return was recorded.
    if (
      !delivery ||
      !loan ||
      !recipient ||
      (delivery.kind === "overdue" &&
        (loan.status !== "approved" ||
          loan.end >= boardDay() ||
          !delivery.key.endsWith(`:${boardDay()}`)))
    ) {
      await ctx.db.patch("emailJobs", jobId, {
        state: "skipped",
        code: "NO_LONGER_ELIGIBLE",
      });
      return null;
    }
    const token = crypto.randomUUID();
    await ctx.db.patch("emailJobs", jobId, {
      state: "preparing",
      attempt: job.attempt + 1,
      token,
      leaseUntil: Date.now() + 120000,
    });
    await ctx.scheduler.runAfter(120000, internal.emailJobs.recover, {
      jobId,
      token,
    });
    return {
      token,
      identity: recipient.identity,
      kind: delivery.kind,
      title: loan.title,
      start: loan.start,
      end: loan.end,
    };
  },
});

export const startSending = internalMutation({
  args: { jobId: v.id("emailJobs"), token: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { jobId, token }) => {
    const job = await ctx.db.get("emailJobs", jobId);
    if (
      !job ||
      job.token !== token ||
      job.state !== "preparing" ||
      (job.leaseUntil ?? 0) <= Date.now()
    )
      return false;
    const delivery = await ctx.db.get("deliveries", job.deliveryId);
    const loan = delivery && (await ctx.db.get("loans", delivery.loanId));
    if (
      env.EMAIL_ENABLED !== "true" ||
      !delivery ||
      !loan ||
      (delivery.kind === "overdue" &&
        (loan.status !== "approved" ||
          loan.end >= boardDay() ||
          !delivery.key.endsWith(`:${boardDay()}`)))
    ) {
      await ctx.db.patch("emailJobs", jobId, {
        state: "skipped",
        code: "NO_LONGER_ELIGIBLE",
        leaseUntil: undefined,
      });
      return false;
    }
    // No automatic retry past this point: Gmail SMTP has no idempotency key.
    await ctx.db.patch("emailJobs", jobId, {
      state: "sending",
      messageId: `<lendloop-${jobId}@${env.GMAIL_USER?.split("@")[1]}>`,
    });
    return true;
  },
});

export const finish = internalMutation({
  args: {
    jobId: v.id("emailJobs"),
    token: v.string(),
    outcome: v.union(
      v.literal("accepted"),
      v.literal("failed"),
      v.literal("uncertain"),
    ),
    messageId: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get("emailJobs", args.jobId);
    if (
      !job ||
      job.token !== args.token ||
      !["preparing", "sending"].includes(job.state)
    )
      return null;
    if (args.outcome === "accepted" && job.state !== "sending") return null;
    await ctx.db.patch("emailJobs", job._id, {
      state: args.outcome,
      leaseUntil: undefined,
      code:
        args.outcome === "accepted"
          ? "SMTP_ACCEPTED"
          : args.outcome === "uncertain"
            ? "CHECK_GMAIL_SENT"
            : "EMAIL_PREPARATION_FAILED",
      ...(args.messageId ? { messageId: args.messageId } : {}),
    });
    if (args.outcome !== "accepted")
      await ctx.db.insert("operations", {
        operation: "email",
        code: args.outcome === "uncertain" ? "EMAIL_UNCERTAIN" : "EMAIL_FAILED",
        resolved: false,
      });
    return null;
  },
});

export const recover = internalMutation({
  args: { jobId: v.id("emailJobs"), token: v.string() },
  returns: v.null(),
  handler: async (ctx, { jobId, token }) => {
    const job = await ctx.db.get("emailJobs", jobId);
    if (
      !job ||
      job.token !== token ||
      (job.leaseUntil ?? Infinity) > Date.now()
    )
      return null;
    if (job.state === "preparing" && job.attempt < 3) {
      await ctx.db.patch("emailJobs", jobId, {
        state: "queued",
        token: undefined,
        leaseUntil: undefined,
      });
      await ctx.scheduler.runAfter(0, internal.email.send, { jobId });
    } else if (job.state === "sending" || job.state === "preparing") {
      await ctx.db.patch("emailJobs", jobId, {
        state: job.state === "sending" ? "uncertain" : "failed",
        leaseUntil: undefined,
        code: "WORKER_INTERRUPTED",
      });
      await ctx.db.insert("operations", {
        operation: "email",
        code: "EMAIL_WORKER_INTERRUPTED",
        resolved: false,
      });
    }
    return null;
  },
});

// Operator-only, after checking Gmail Sent by the job's deterministic Message-ID.
// This is deliberately never invoked by cron or a browser.
export const reconcile = internalMutation({
  args: {
    jobId: v.id("emailJobs"),
    resolution: v.union(
      v.literal("confirmed_sent"),
      v.literal("confirmed_not_sent"),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { jobId, resolution }) => {
    const job = await ctx.db.get("emailJobs", jobId);
    if (!job || !["failed", "uncertain"].includes(job.state)) return null;
    const state =
      resolution === "confirmed_sent"
        ? ("accepted" as const)
        : ("queued" as const);
    await ctx.db.patch("emailJobs", jobId, {
      state,
      token: undefined,
      leaseUntil: undefined,
      code: resolution,
    });
    await ctx.db.insert("audit", {
      actor: "operator",
      target: jobId,
      before: job.state,
      after: state,
      reason: resolution,
    });
    if (state === "queued")
      await ctx.scheduler.runAfter(0, internal.email.send, { jobId });
    return null;
  },
});
