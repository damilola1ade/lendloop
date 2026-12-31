import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { status } from "./schema";
import { viewer, administrator, fail, command } from "./lib/auth";
import {
  approved,
  event,
  transition,
  loanProjection,
  clock,
} from "./lib/loans";
import {
  boardDay,
  validateRange,
  overlaps,
  addDays,
  days,
} from "../shared/domain";
import { loan } from "./projections";
export const request = mutation({
  args: {
    toolId: v.id("tools"),
    start: v.string(),
    end: v.string(),
    commandId: v.string(),
  },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const u = await viewer(ctx);
    return command(ctx, u, "request", args.commandId, args, async () => {
      const t = await ctx.db.get(args.toolId);
      if (!t?.active) fail("NOT_FOUND");
      if (t.ownerId === u._id) fail("SELF_BORROW");
      const today = boardDay();
      try {
        validateRange(args.start, args.end, today);
      } catch {
        fail("INVALID_RANGE");
      }
      const booked = await approved(ctx, t._id);
      if (booked.some((l) => l.end < today)) fail("TOOL_OVERDUE");
      if (booked.some((l) => overlaps(args.start, args.end, l.start, l.end)))
        fail("DATES_TAKEN");
      const pending = await ctx.db
        .query("loans")
        .withIndex("tool", (q) => q.eq("toolId", t._id).eq("status", "pending"))
        .take(32);
      if (pending.some((l) => l.borrowerId === u._id)) fail("ALREADY_PENDING");
      if (pending.length >= 32) fail("REQUEST_LIMIT");
      const id = await ctx.db.insert("loans", {
        toolId: t._id,
        lenderId: t.ownerId,
        borrowerId: u._id,
        title: t.name,
        category: t.category,
        start: args.start,
        end: args.end,
        status: "pending",
        revision: 1,
        updatedAt: Date.now(),
      });
      await event(ctx, (await ctx.db.get(id))!, "request.created");
      return id;
    });
  },
});
export const decide = mutation({
  args: {
    id: v.id("loans"),
    revision: v.number(),
    action: v.union(
      v.literal("approve"),
      v.literal("decline"),
      v.literal("cancel"),
      v.literal("return"),
    ),
    commandId: v.string(),
  },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const u = await viewer(ctx);
    return command(ctx, u, "decide", args.commandId, args, async () => {
      const l = await ctx.db.get(args.id);
      if (!l) fail("NOT_FOUND");
      const owner = l.lenderId === u._id,
        borrower = l.borrowerId === u._id;
      if (args.action === "cancel" ? !borrower : !owner) fail("FORBIDDEN");
      if (l.revision !== args.revision) fail("REVISION_CONFLICT");
      const today = boardDay();
      if (args.action === "cancel") {
        if (!(
          l.status === "pending" ||
          (l.status === "approved" && l.start > today)
        ))
          fail("INVALID_STATE");
        await transition(ctx, l, "cancelled");
      } else if (args.action === "return") {
        if (l.status !== "approved" || l.start > today) fail("INVALID_STATE");
        await transition(ctx, l, "returned");
      } else {
        if (l.status !== "pending") fail("INVALID_STATE");
        if (args.action === "decline") {
          await transition(ctx, l, "declined", "OWNER_DECLINED");
          return l._id;
        }
        const t = await ctx.db.get(l.toolId);
        if (!t?.active) fail("NOT_FOUND");
        try {
          validateRange(l.start, l.end, today);
        } catch {
          fail("INVALID_RANGE");
        }
        const booked = await approved(ctx, t._id);
        if (booked.some((b) => b.end < today)) fail("TOOL_OVERDUE");
        if (booked.length >= 127) fail("RESERVATION_LIMIT");
        if (booked.some((b) => overlaps(l.start, l.end, b.start, b.end)))
          fail("DATES_TAKEN");
        // Shared revision plus indexed day reads participate in Convex OCC.
        await ctx.db.patch(t._id, { scheduleRevision: t.scheduleRevision + 1 });
        for (let i = 0; i < days(l.start, l.end); i++) {
          const day = addDays(l.start, i);
          const occupied = await ctx.db
            .query("reservations")
            .withIndex("day", (q) => q.eq("toolId", t._id).eq("day", day))
            .unique();
          if (occupied) fail("DATES_TAKEN");
          await ctx.db.insert("reservations", {
            toolId: t._id,
            day,
            loanId: l._id,
          });
        }
        await transition(ctx, l, "approved");
        for (const other of await ctx.db
          .query("loans")
          .withIndex("tool", (q) =>
            q.eq("toolId", t._id).eq("status", "pending"),
          )
          .take(32))
          if (
            other._id !== l._id &&
            overlaps(l.start, l.end, other.start, other.end)
          )
            await transition(ctx, other, "declined", "DATES_TAKEN");
      }
      return l._id;
    });
  },
});
export const list = query({
  args: {
    scope: v.union(
      v.literal("incoming"),
      v.literal("requests"),
      v.literal("admin"),
    ),
    status: v.optional(status),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    ...paginationResultValidator(loan).fields,
    day: v.string(),
  }),
  handler: async (ctx, args) => {
    const u =
      args.scope === "admin" ? await administrator(ctx) : await viewer(ctx);
    const { day } = await clock(ctx);
    const base =
      args.scope === "admin"
        ? ctx.db.query("loans")
        : args.scope === "incoming"
          ? ctx.db
              .query("loans")
              .withIndex("lender", (q) =>
                args.status
                  ? q.eq("lenderId", u._id).eq("status", args.status)
                  : q.eq("lenderId", u._id),
              )
          : ctx.db
              .query("loans")
              .withIndex("borrower", (q) =>
                args.status
                  ? q.eq("borrowerId", u._id).eq("status", args.status)
                  : q.eq("borrowerId", u._id),
              );
    const page = await base
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(args.paginationOpts.numItems, 24),
      });
    return {
      ...page,
      day,
      page: await Promise.all(
        page.page.map((l) => loanProjection(ctx, l, u._id)),
      ),
    };
  },
});
export const byId = query({
  args: { id: v.string() },
  returns: v.union(loan, v.null()),
  handler: async (ctx, { id }) => {
    const u = await viewer(ctx);
    const normalized = ctx.db.normalizeId('loans', id);
    if (!normalized) return null;
    const l = await ctx.db.get('loans', normalized);
    if (
      !l ||
      !(l.borrowerId === u._id || l.lenderId === u._id || u.role === "admin")
    )
      return null;
    return loanProjection(ctx, l, u._id);
  },
});
export const pendingCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const u = await viewer(ctx);
    return (
      await ctx.db
        .query("loans")
        .withIndex("lender", (q) =>
          q.eq("lenderId", u._id).eq("status", "pending"),
        )
        .take(1000)
    ).length;
  },
});
