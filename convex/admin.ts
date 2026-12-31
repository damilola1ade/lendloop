import { v } from "convex/values";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { query, mutation } from "./_generated/server";
import { administrator, command, fail, person, self } from "./lib/auth";
import { lender, member } from "./projections";
import { role } from "./schema";

export const users = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(member),
  handler: async (ctx, { paginationOpts }) => {
    await administrator(ctx);
    const page = await ctx.db
      .query("users")
      .withIndex("identity")
      .paginate(paginationOpts);
    return { ...page, page: page.page.map(self) };
  },
});

export const setRole = mutation({
  args: { id: v.id("users"), role, expected: role, commandId: v.string() },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const actor = await administrator(ctx);
    return command(ctx, actor, "role", args.commandId, args, async () => {
      const target = await ctx.db.get("users", args.id);
      if (!target) fail("NOT_FOUND");
      if (target.role === args.role) return target._id;
      if (target.role !== args.expected) fail("REVISION_CONFLICT");
      if (target.role === "admin" && args.role === "user") {
        // Two indexed rows are enough to prove another admin exists. Reading
        // this range in the transaction also protects concurrent demotions.
        const admins = await ctx.db
          .query("users")
          .withIndex("role", (q) => q.eq("role", "admin"))
          .take(2);
        if (!admins.some((user) => user._id !== target._id)) fail("LAST_ADMIN");
      }
      await ctx.db.patch("users", target._id, { role: args.role });
      await ctx.db.insert("audit", {
        actor: actor._id,
        target: target._id,
        before: target.role,
        after: args.role,
        reason: "ROLE_ASSIGNMENT",
      });
      return target._id;
    });
  },
});
export const lenders = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(lender),
  handler: async (ctx, args) => {
    await administrator(ctx);
    const page = await ctx.db.query("users").paginate({
      ...args.paginationOpts,
      numItems: Math.min(24, args.paginationOpts.numItems),
    });
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (u) => ({
          ...person(u),
          listings: (
            await ctx.db
              .query("tools")
              .withIndex("owner", (q) =>
                q.eq("ownerId", u._id).eq("active", true),
              )
              .take(1000)
          ).length,
        })),
      ),
    };
  },
});
export const setTrusted = mutation({
  args: {
    id: v.id("users"),
    trusted: v.boolean(),
    expected: v.boolean(),
    commandId: v.string(),
  },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const u = await administrator(ctx);
    return command(ctx, u, "trust", args.commandId, args, async () => {
      const target = await ctx.db.get(args.id);
      if (!target) fail("NOT_FOUND");
      if (target.trusted === args.trusted) return target._id;
      if (target.trusted !== args.expected) fail("REVISION_CONFLICT");
      await ctx.db.patch(target._id, { trusted: args.trusted });
      await ctx.db.insert("audit", {
        actor: u._id,
        target: target._id,
        before: String(target.trusted),
        after: String(args.trusted),
        reason: "TRUST_ASSIGNMENT",
      });
      return target._id;
    });
  },
});
export const operations = query({
  args: {},
  returns: v.array(
    v.object({ code: v.string(), operation: v.string(), at: v.number() }),
  ),
  handler: async (ctx) => {
    await administrator(ctx);
    return (
      await ctx.db
        .query("operations")
        .withIndex("open", (q) => q.eq("resolved", false))
        .take(50)
    ).map((o) => ({
      code: o.code,
      operation: o.operation,
      at: o._creationTime,
    }));
  },
});
