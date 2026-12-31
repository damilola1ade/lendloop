import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { category, condition } from "./schema";
import { listingSchema } from "../shared/domain";
import { viewer, administrator, fail, command } from "./lib/auth";
import {
  availability,
  toolProjection,
  approved,
  transition,
  clock,
} from "./lib/loans";
import { tool, detail } from "./projections";
const fields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};
export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    category: v.optional(category),
    available: v.optional(v.boolean()),
  },
  returns: paginationResultValidator(tool),
  handler: async (ctx, args) => {
    const user = await viewer(ctx);
    await clock(ctx);
    const search = args.search?.trim().toLowerCase().slice(0, 80);
    const base = search
      ? ctx.db.query("tools").withSearchIndex("search", (q) => {
          const s = q.search("search", search).eq("active", true);
          return args.category ? s.eq("category", args.category) : s;
        })
      : args.category
        ? ctx.db
            .query("tools")
            .withIndex("category", (q) =>
              q.eq("active", true).eq("category", args.category!),
            )
            .order("desc")
        : ctx.db
            .query("tools")
            .withIndex("active", (q) => q.eq("active", true))
            .order("desc");
    const page = await base.paginate({
      ...args.paginationOpts,
      numItems: Math.min(args.paginationOpts.numItems, 24),
    });
    const projected = await Promise.all(
      page.page.map((t) => toolProjection(ctx, t, user._id)),
    );
    return {
      ...page,
      page: args.available
        ? projected.filter((t) => t.status === "Available")
        : projected,
    };
  },
});
export const mine = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ ...tool.fields, pending: v.number() }),
  ),
  handler: async (ctx, args) => {
    const u = await viewer(ctx);
    await clock(ctx);
    const page = await ctx.db
      .query("tools")
      .withIndex("owner", (q) => q.eq("ownerId", u._id).eq("active", true))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(24, args.paginationOpts.numItems),
      });
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (t) => ({
          ...(await toolProjection(ctx, t, u._id)),
          pending: (
            await ctx.db
              .query("loans")
              .withIndex("tool", (q) =>
                q.eq("toolId", t._id).eq("status", "pending"),
              )
              .take(32)
          ).length,
        })),
      ),
    };
  },
});
export const byId = query({
  args: { id: v.id("tools") },
  returns: v.union(detail, v.null()),
  handler: async (ctx, { id }) => {
    const u = await viewer(ctx),
      t = await ctx.db.get(id);
    const { day, zone } = await clock(ctx);
    if (!t?.active) return null;
    const loans = await approved(ctx, id);
    const pending = await ctx.db
      .query("loans")
      .withIndex("tool", (q) => q.eq("toolId", id).eq("status", "pending"))
      .take(32);
    return {
      ...(await toolProjection(ctx, t, u._id)),
      day,
      zone,
      blocked: loans.map((l) => ({ start: l.start, end: l.end })),
      pending: pending.some((l) => l.borrowerId === u._id),
    };
  },
});
export const save = mutation({
  args: {
    ...fields,
    id: v.optional(v.id("tools")),
    revision: v.optional(v.number()),
    commandId: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const u = await viewer(ctx);
    return command(ctx, u, "save", args.commandId, args, async () => {
      const parsed = listingSchema.safeParse({
        name: args.name,
        category: args.category,
        condition: args.condition,
        description: args.description,
      });
      if (!parsed.success) fail("INVALID_LISTING");
      const data = {
        ...parsed.data,
        search: (parsed.data.name + " " + parsed.data.category).toLowerCase(),
      };
      if (args.id) {
        const t = await ctx.db.get(args.id);
        if (!t?.active) fail("NOT_FOUND");
        if (t.ownerId !== u._id) fail("FORBIDDEN");
        if (t.revision !== args.revision) fail("REVISION_CONFLICT");
        await ctx.db.patch(t._id, { ...data, revision: t.revision + 1 });
        return t._id;
      }
      return ctx.db.insert("tools", {
        ...data,
        ownerId: u._id,
        revision: 1,
        scheduleRevision: 0,
        active: true,
      });
    });
  },
});
export const remove = mutation({
  args: { id: v.id("tools"), revision: v.number(), commandId: v.string() },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const u = await viewer(ctx);
    return command(ctx, u, "remove", args.commandId, args, async () => {
      const t = await ctx.db.get(args.id);
      if (!t?.active) fail("NOT_FOUND");
      if (t.ownerId !== u._id && u.role !== "admin") fail("FORBIDDEN");
      if (t.revision !== args.revision) fail("REVISION_CONFLICT");
      if (u.role !== "admin" && (await approved(ctx, t._id)).length)
        fail("ACTIVE_LOANS");
      await ctx.db.patch(t._id, {
        active: false,
        removedAt: Date.now(),
        revision: t.revision + 1,
        scheduleRevision: t.scheduleRevision + 1,
      });
      for (const l of await ctx.db
        .query("loans")
        .withIndex("tool", (q) => q.eq("toolId", t._id).eq("status", "pending"))
        .take(32))
        await transition(ctx, l, "declined", "LISTING_REMOVED");
      await ctx.db.insert("audit", {
        actor: u._id,
        target: t._id,
        before: "active",
        after: "removed",
        reason: u.role === "admin" ? "ADMIN_REMOVAL" : "OWNER_REMOVAL",
      });
      return t._id;
    });
  },
});
export const adminList = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(tool),
  handler: async (ctx, args) => {
    const u = await administrator(ctx);
    const page = await ctx.db
      .query("tools")
      .withIndex("active", (q) => q.eq("active", true))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(24, args.paginationOpts.numItems),
      });
    return {
      ...page,
      page: await Promise.all(
        page.page.map((t) => toolProjection(ctx, t, u._id)),
      ),
    };
  },
});
export const publicList = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    category: v.optional(category),
  },
  returns: v.object({
    page: v.array(v.object({ name: v.string(), category })),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    await clock(ctx);
    const search = args.search?.trim().toLowerCase().slice(0, 80);
    const base = search
      ? ctx.db.query("tools").withSearchIndex("search", (q) => {
          const s = q.search("search", search).eq("active", true);
          return args.category ? s.eq("category", args.category) : s;
        })
      : args.category
        ? ctx.db
            .query("tools")
            .withIndex("category", (q) =>
              q.eq("active", true).eq("category", args.category!),
            )
            .order("desc")
        : ctx.db
            .query("tools")
            .withIndex("active", (q) => q.eq("active", true))
            .order("desc");
    const page = await base.paginate({
      ...args.paginationOpts,
      numItems: Math.min(args.paginationOpts.numItems, 24),
    });
    const results = [];
    for (const t of page.page)
      if ((await availability(ctx, t._id)) === "Available")
        results.push({ name: t.name, category: t.category });
    return {
      page: results,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

export const lookup = query({
  args: { slug: v.string() },
  returns: v.union(detail, v.null()),
  handler: async (ctx, { slug }) => {
    const u = await viewer(ctx);
    const id = ctx.db.normalizeId("tools", slug);
    if (!id) return null;
    const t = await ctx.db.get(id);
    if (!t?.active) return null;
    const { day, zone } = await clock(ctx);
    const loans = await approved(ctx, id);
    const pending = await ctx.db
      .query("loans")
      .withIndex("tool", (q) => q.eq("toolId", id).eq("status", "pending"))
      .take(32);
    return {
      ...(await toolProjection(ctx, t, u._id)),
      day,
      zone,
      blocked: loans.map((l) => ({ start: l.start, end: l.end })),
      pending: pending.some((l) => l.borrowerId === u._id),
    };
  },
});
