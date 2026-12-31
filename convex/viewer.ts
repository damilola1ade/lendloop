import { mutation, query, internalMutation, env } from "./_generated/server";
import { v } from "convex/values";
import { member } from "./projections";
import { clock } from "./lib/loans";
import { self, fail } from "./lib/auth";
import { profileName } from "../shared/profile";
export const ensure = mutation({
  args: {
    imageUrl: v.optional(v.union(v.string(), v.null())),
    alias: v.optional(v.string()),
  },
  returns: member,
  handler: async (ctx, { imageUrl, alias }) => {
    const i = await ctx.auth.getUserIdentity();
    if (!i) fail("UNAUTHENTICATED");
    const old = await ctx.db
      .query("users")
      .withIndex("identity", (q) => q.eq("identity", i.tokenIdentifier))
      .unique();
    // The photo is profile content; the authenticated identity determines whose profile changes.
    if (imageUrl) {
      let valid = false;
      try {
        valid =
          imageUrl.length <= 2048 && new URL(imageUrl).protocol === "https:";
      } catch {}
      if (!valid) fail("INVALID_PHOTO");
    } else if (imageUrl === "") fail("INVALID_PHOTO");
    const name = alias === undefined ? undefined : profileName(alias);
    if (old) {
      const changes = {
        ...(imageUrl !== undefined && (old.imageUrl ?? null) !== imageUrl
          ? { imageUrl: imageUrl ?? undefined }
          : {}),
        ...(name !== undefined && old.alias !== name ? { alias: name } : {}),
      };
      if (Object.keys(changes).length) {
        await ctx.db.patch("users", old._id, changes);
        return self({ ...old, ...changes });
      }
      return self(old);
    }
    const id = await ctx.db.insert("users", {
      identity: i.tokenIdentifier,
      alias:
        name ??
        profileName(
          i.name,
          [i.givenName, i.familyName].filter(Boolean).join(" "),
          i.email,
        ),
      avatar: Math.floor(Math.random() * 9),
      ...(imageUrl ? { imageUrl } : {}),
      role: "user",
      trusted: false,
    });
    return self((await ctx.db.get(id))!);
  },
});
export const me = query({
  args: {},
  returns: v.union(member, v.null()),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("identity", (q) => q.eq("identity", identity.tokenIdentifier))
      .unique();
    return user ? self(user) : null;
  },
});
export const board = query({
  args: {},
  returns: v.object({ day: v.string(), zone: v.string() }),
  handler: async (ctx) => {
    const { day, zone } = await clock(ctx);
    return { day, zone };
  },
});
export const bootstrapAdmin = internalMutation({
  args: { identity: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (
      env.ADMIN_BOOTSTRAP_ENABLED !== "true" ||
      args.identity !== env.ADMIN_BOOTSTRAP_IDENTITY
    )
      fail("FORBIDDEN");
    const user = await ctx.db
      .query("users")
      .withIndex("identity", (q) => q.eq("identity", args.identity))
      .unique();
    if (!user) fail("NOT_FOUND");
    if (user.role === "admin") return null;
    const existingAdmin = await ctx.db
      .query("users")
      .withIndex("role", (q) => q.eq("role", "admin"))
      .first();
    if (existingAdmin) fail("ADMIN_ALREADY_CONFIGURED");
    await ctx.db.patch(user._id, { role: "admin" });
    await ctx.db.insert("audit", {
      actor: "operator",
      target: user._id,
      before: user.role,
      after: "admin",
      reason: "BOOTSTRAP",
    });
    return null;
  },
});
