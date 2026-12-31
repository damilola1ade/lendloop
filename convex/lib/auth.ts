import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
export function fail(code: string): never {
  throw new ConvexError({ code });
}
export async function viewer(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return fail("UNAUTHENTICATED");
  const user = await ctx.db
    .query("users")
    .withIndex("identity", (q) => q.eq("identity", identity.tokenIdentifier))
    .unique();
  if (!user) return fail("UNAUTHENTICATED");
  return user;
}
export async function administrator(ctx: QueryCtx | MutationCtx) {
  const user = await viewer(ctx);
  if (user.role !== "admin") fail("FORBIDDEN");
  return user;
}
export const person = (u: Doc<"users">) => ({
  id: u._id,
  alias: u.alias,
  avatar: u.avatar,
  trusted: u.trusted,
  ...(u.imageUrl ? { imageUrl: u.imageUrl } : {}),
});
export const self = (u: Doc<"users">) => ({ ...person(u), role: u.role });
export async function command<T extends string>(
  ctx: MutationCtx,
  u: Doc<"users">,
  operation: string,
  key: string,
  payload: unknown,
  run: () => Promise<T>,
) {
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key)) fail("INVALID_COMMAND");
  const fingerprint = JSON.stringify(payload);
  const prior = await ctx.db
    .query("commands")
    .withIndex("key", (q) =>
      q.eq("actorId", u._id).eq("operation", operation).eq("key", key),
    )
    .unique();
  if (prior) {
    if (prior.fingerprint !== fingerprint) fail("COMMAND_REUSED");
    return prior.result as T;
  }
  const minute = Math.floor(Date.now() / 60000);
  const rate = await ctx.db
    .query("rates")
    .withIndex("actor", (q) =>
      q.eq("actorId", u._id).eq("operation", operation).eq("minute", minute),
    )
    .unique();
  if ((rate?.count ?? 0) >= (operation === "request" ? 10 : 30))
    fail("RATE_LIMITED");
  if (rate) await ctx.db.patch(rate._id, { count: rate.count + 1 });
  else
    await ctx.db.insert("rates", {
      actorId: u._id,
      operation,
      minute,
      count: 1,
    });
  const result = await run();
  await ctx.db.insert("commands", {
    actorId: u._id,
    operation,
    key,
    fingerprint,
    result,
    expiresAt: Date.now() + 7 * 86400000,
  });
  return result;
}
