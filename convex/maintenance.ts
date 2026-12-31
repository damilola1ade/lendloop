import { env } from "./_generated/server";
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { boardDay } from "../shared/domain";
import { transition } from "./lib/loans";
import { internal } from "./_generated/api";
export const tick = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const day = boardDay(),
      zone = env.BOARD_TIMEZONE || "UTC";
    const c = await ctx.db
      .query("boardClock")
      .withIndex("key", (q) => q.eq("key", "board"))
      .unique();
    if (c) {
      if (c.day !== day) await ctx.db.patch(c._id, { day, zone });
    } else await ctx.db.insert("boardClock", { key: "board", day, zone });
    for (const l of await ctx.db
      .query("loans")
      .withIndex("start", (q) => q.eq("status", "pending").lt("start", day))
      .take(100))
      await transition(ctx, l, "expired", "START_PASSED");
    if (env.AUTOMATION_ENABLED === "true") {
      const queued = await ctx.db
        .query("outbox")
        .withIndex("due", (q) =>
          q.eq("state", "queued").lte("nextAttemptAt", Date.now()),
        )
        .take(50);
      const abandoned = await ctx.db
        .query("outbox")
        .withIndex("lease", (q) =>
          q.eq("state", "leased").lte("leaseUntil", Date.now()),
        )
        .take(50);
      for (const e of [...queued, ...abandoned])
        await ctx.scheduler.runAfter(0, internal.automation.dispatch, {
          eventId: e._id,
        });
    }
    if (env.EMAIL_ENABLED === "true") {
      for (const job of await ctx.db
        .query("emailJobs")
        .withIndex("state", (q) => q.eq("state", "queued"))
        .take(50)) {
        await ctx.scheduler.runAfter(0, internal.email.send, {
          jobId: job._id,
        });
      }
    }
    for (const r of await ctx.db
      .query("serviceReceipts")
      .withIndex("expiry", (q) => q.lt("expiresAt", Date.now()))
      .take(100))
      await ctx.db.delete(r._id);
    for (const r of await ctx.db
      .query("commands")
      .withIndex("expiry", (q) => q.lt("expiresAt", Date.now()))
      .take(100))
      await ctx.db.delete(r._id);
    const latest = await ctx.db.query("runs").order("desc").first();
    if (
      env.AUTOMATION_ENABLED === "true" &&
      (!latest || Date.now() - latest._creationTime > 26 * 3600000)
    ) {
      const old = await ctx.db
        .query("operations")
        .withIndex("open", (q) => q.eq("resolved", false))
        .filter((q) => q.eq(q.field("code"), "MISSED_DAILY_RUN"))
        .first();
      if (!old)
        await ctx.db.insert("operations", {
          code: "MISSED_DAILY_RUN",
          operation: "overdue",
          resolved: false,
        });
    }
    return null;
  },
});
