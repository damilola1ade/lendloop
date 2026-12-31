"use node";
import nodemailer from "nodemailer";
import { v } from "convex/values";
import { internalAction, env } from "./_generated/server";
import { internal } from "./_generated/api";
import { clerkSubject, emailMessage, verifiedEmail } from "../shared/email";

function gmail() {
  if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD)
    throw new Error("EMAIL_NOT_CONFIGURED");
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: env.GMAIL_USER,
      pass: env.GMAIL_APP_PASSWORD.replace(/\s/g, ""),
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  });
}

async function recipientEmail(identity: string) {
  if (!env.CLERK_SECRET_KEY) throw new Error("EMAIL_NOT_CONFIGURED");
  const subject = clerkSubject(identity, env.CLERK_JWT_ISSUER_DOMAIN);
  const response = await fetch(
    `https://api.clerk.com/v1/users/${encodeURIComponent(subject)}`,
    {
      headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error("EMAIL_LOOKUP_FAILED");
  return verifiedEmail(await response.json());
}

// Operator-only authentication check. Does not send an email.
export const check = internalAction({
  args: {},
  returns: v.object({ ready: v.boolean(), code: v.string() }),
  handler: async (ctx): Promise<{ ready: boolean; code: string }> => {
    if (!env.CLERK_SECRET_KEY || !env.APP_URL)
      return { ready: false, code: "MISSING_CONFIG" };
    let code = "INVALID_APP_URL";
    try {
      emailMessage(
        "request.created",
        { title: "Check", start: "", end: "" },
        env.APP_URL,
      );
      const identity = await ctx.runQuery(
        internal.emailJobs.connectionIdentity,
        {},
      );
      code = "CLERK_LOOKUP_FAILED";
      if (identity) await recipientEmail(identity);
      code = "GMAIL_CONNECTION_FAILED";
      await gmail().verify();
      return { ready: true, code: "GMAIL_CONNECTED" };
    } catch {
      return { ready: false, code };
    }
  },
});

export const send = internalAction({
  args: { jobId: v.id("emailJobs") },
  returns: v.null(),
  handler: async (ctx, { jobId }): Promise<null> => {
    const job = await ctx.runMutation(internal.emailJobs.claim, { jobId });
    if (!job) return null;
    let sending = false;
    try {
      if (!env.CLERK_SECRET_KEY || !env.APP_URL)
        throw new Error("EMAIL_NOT_CONFIGURED");
      const to = await recipientEmail(job.identity);
      const message = emailMessage(job.kind, job, env.APP_URL);
      const transport = gmail();
      // A lost response here may still mean the mutation committed.
      sending = true;
      const allowed = await ctx.runMutation(internal.emailJobs.startSending, {
        jobId,
        token: job.token,
      });
      if (!allowed) return null;
      const messageId = `<lendloop-${jobId}@${env.GMAIL_USER!.split("@")[1]}>`;
      const result = await transport.sendMail({
        from: { name: "LendLoop", address: env.GMAIL_USER! },
        to: { address: to, name: "" },
        ...message,
        messageId,
      });
      if (!result.accepted.length || result.rejected.length)
        throw new Error("SMTP_NOT_ACCEPTED");
      await ctx.runMutation(internal.emailJobs.finish, {
        jobId,
        token: job.token,
        outcome: "accepted",
        messageId,
      });
    } catch {
      // Never log SMTP/Clerk exceptions: they can include addresses or credentials.
      await ctx.runMutation(internal.emailJobs.finish, {
        jobId,
        token: job.token,
        outcome: sending ? "uncertain" : "failed",
      });
    }
    return null;
  },
});
