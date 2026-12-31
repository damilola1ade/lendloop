import { v } from "convex/values";
import { category, condition, status } from "./schema";

export const person = v.object({
  id: v.id("users"),
  alias: v.string(),
  avatar: v.number(),
  imageUrl: v.optional(v.string()),
  trusted: v.boolean(),
});
export const member = v.object({
  ...person.fields,
  role: v.union(v.literal("user"), v.literal("admin")),
});
export const tool = v.object({
  id: v.id("tools"),
  name: v.string(),
  category,
  condition,
  description: v.string(),
  revision: v.number(),
  owner: person,
  own: v.boolean(),
  status: v.string(),
});
export const detail = v.object({
  ...tool.fields,
  day: v.string(),
  zone: v.string(),
  blocked: v.array(v.object({ start: v.string(), end: v.string() })),
  pending: v.boolean(),
});
export const loan = v.object({
  id: v.id("loans"),
  toolId: v.id("tools"),
  title: v.string(),
  category,
  start: v.string(),
  end: v.string(),
  status,
  revision: v.number(),
  reason: v.union(v.string(), v.null()),
  lender: person,
  borrower: person,
  submittedAt: v.number(),
  handoffWarning: v.boolean(),
  activity: v.array(
    v.object({
      kind: v.string(),
      state: v.string(),
      at: v.number(),
      reason: v.union(v.string(), v.null()),
    }),
  ),
  notifications: v.array(v.object({ kind: v.string(), sentAt: v.number() })),
});
export const lender = v.object({ ...person.fields, listings: v.number() });
