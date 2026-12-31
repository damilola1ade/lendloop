import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { viewer, fail } from "./lib/auth";

const labels: Record<string, string> = {
  "request.created": "New borrow request",
  "request.approved": "Request approved",
  "request.declined": "Request declined",
  "request.cancelled": "Request cancelled",
  "request.expired": "Request expired",
  "loan.returned": "Return confirmed",
  overdue: "Tool return reminder",
};

export const unread = query({
  args: {},
  // A bounded badge, not a whole-table count: 100 means display "99+".
  returns: v.number(),
  handler: async (ctx) => {
    const user = await viewer(ctx);
    const rows = await ctx.db
      .query("deliveries")
      .withIndex("unread", (q) =>
        q
          .eq("recipientId", user._id)
          .eq("readAt", undefined)
          .gt("_creationTime", user.notificationsReadThrough ?? 0),
      )
      .take(100);
    return rows.length;
  },
});

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      id: v.id("deliveries"),
      title: v.string(),
      tool: v.string(),
      href: v.string(),
      at: v.number(),
      read: v.boolean(),
    }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const user = await viewer(ctx);
    const page = await ctx.db
      .query("deliveries")
      .withIndex("recipient", (q) => q.eq("recipientId", user._id))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (notice) => {
          const loan = await ctx.db.get("loans", notice.loanId);
          return {
            id: notice._id,
            title: labels[notice.kind] ?? "Request updated",
            tool: loan?.title ?? "Tool no longer available",
            href: `${loan?.lenderId === user._id ? "/incoming" : "/requests"}?loan=${notice.loanId}`,
            at: notice.sentAt,
            read:
              notice.readAt !== undefined ||
              notice._creationTime <= (user.notificationsReadThrough ?? 0),
          };
        }),
      ),
    };
  },
});

export const markRead = mutation({
  args: { id: v.id("deliveries") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const user = await viewer(ctx);
    const notice = await ctx.db.get("deliveries", id);
    if (!notice || notice.recipientId !== user._id) fail("NOT_FOUND");
    if (notice.readAt === undefined)
      await ctx.db.patch("deliveries", id, { readAt: Date.now() });
    return null;
  },
});

export const markAllRead = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await viewer(ctx);
    const latest = await ctx.db
      .query("deliveries")
      .withIndex("recipient", (q) => q.eq("recipientId", user._id))
      .order("desc")
      .first();
    // One write clears all existing notices, including unloaded pages. New
    // deliveries sort after this cursor and remain unread.
    if (latest)
      await ctx.db.patch("users", user._id, {
        notificationsReadThrough: Math.max(
          user.notificationsReadThrough ?? 0,
          latest._creationTime,
        ),
      });
    return null;
  },
});
