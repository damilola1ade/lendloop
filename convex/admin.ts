import { v } from "convex/values";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { query, mutation } from "./_generated/server";
import { administrator, command, fail, person } from "./lib/auth";
import { lender } from "./projections";
export const lenders = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(lender),
  handler: async (ctx, args) => {
    await administrator(ctx);
    const page = await ctx.db
      .query("users")
      .paginate({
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
