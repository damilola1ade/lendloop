import { httpRouter } from "convex/server";
import { httpAction, env } from "./_generated/server";
import { internal } from "./_generated/api";
import { readBody, verify, TransportError } from "../shared/transport";
import { z } from "zod";
import type { Id } from "./_generated/dataModel";
const http = httpRouter();
const schemas = {
  "/automation/v1/notifications/deliver": z
    .object({
      v: z.literal(1),
      eventId: z.string().max(100),
      template: z.enum([
        "created",
        "approved",
        "declined",
        "cancelled",
        "expired",
        "returned",
      ]),
    })
    .strict(),
  "/automation/v1/overdue/page": z
    .object({
      v: z.literal(1),
      cursor: z.string().max(200).nullable(),
      limit: z.number().int().min(1).max(50),
    })
    .strict(),
  "/automation/v1/reminders/deliver": z
    .object({
      v: z.literal(1),
      ref: z.string().max(100),
      boardDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      template: z.literal("overdue"),
    })
    .strict(),
  "/automation/v1/runs/finish": z
    .object({
      v: z.literal(1),
      key: z.string().max(100),
      day: z.string().max(10),
      startedAt: z.number(),
      pages: z.number(),
      eligible: z.number(),
      delivered: z.number(),
      skipped: z.number(),
      failed: z.number(),
    })
    .strict(),
  "/automation/v1/errors": z
    .object({
      v: z.literal(1),
      execution: z.string().max(100),
      operation: z.enum(["notification", "overdue", "unknown"]),
      code: z.enum(["WORKFLOW_FAILED", "PERMANENT_ITEM_FAILURE"]),
    })
    .strict(),
};
for (const path of Object.keys(schemas))
  http.route({
    path,
    method: "POST",
    handler: httpAction(async (ctx, req) => {
      try {
        const body = await readBody(req);
        const id = env.INBOUND_KEY_ID,
          secret = env.INBOUND_HMAC_KEY;
        if (!id || !secret) return new Response("Unavailable", { status: 503 });
        const nonce = await verify(path, body, req.headers, { [id]: secret });
        await ctx.runMutation(internal.automation.claimNonce, {
          key: "inbound:" + nonce,
        });
        const parsed = schemas[path as keyof typeof schemas].safeParse(
          JSON.parse(new TextDecoder().decode(body)),
        );
        if (!parsed.success)
          return new Response("Invalid payload", { status: 422 });
        const data = parsed.data;
        let result: unknown;
        if ("eventId" in data)
          result = await ctx.runMutation(internal.automation.deliver, {
            eventId: data.eventId as Id<"outbox">,
            template: data.template,
          });
        else if ("cursor" in data)
          result = await ctx.runMutation(internal.automation.overduePage, {
            cursor: data.cursor,
            limit: data.limit,
          });
        else if ("ref" in data)
          result = await ctx.runMutation(internal.automation.remind, {
            ref: data.ref as Id<"reminderRefs">,
            boardDate: data.boardDate,
            template: data.template,
          });
        else if ("key" in data) {
          const { v: version, ...summary } = data;
          void version;
          result = await ctx.runMutation(internal.automation.finish, summary);
        } else {
          const { v: version, ...error } = data;
          void version;
          result = await ctx.runMutation(internal.automation.report, error);
        }
        return Response.json(result, {
          headers: { "Cache-Control": "no-store" },
        });
      } catch (e) {
        if (e instanceof TransportError)
          return Response.json({ error: e.code }, { status: e.status });
        const replay = e instanceof Error && e.message.includes("REPLAY");
        return Response.json(
          { error: replay ? "REPLAY" : "INVALID_REQUEST" },
          { status: replay ? 409 : 422 },
        );
      }
    }),
  });
export default http;
