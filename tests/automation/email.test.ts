import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { clerkSubject, emailMessage, verifiedEmail } from "../../shared/email";

const smtp = vi.hoisted(() => ({ sendMail: vi.fn(), verify: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => smtp } }));
const modules = import.meta.glob("../../convex/**/*.ts");
const clerkUser = {
  primary_email_address_id: "email_owner",
  email_addresses: [
    {
      id: "email_owner",
      email_address: "owner@example.com",
      verification: { status: "verified" },
    },
  ],
};

async function setup(overdue = false) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const lenderId = await ctx.db.insert("users", {
      identity: "https://clerk.test|user_owner",
      alias: "Owner",
      avatar: 0,
      trusted: false,
      role: "user",
    });
    const borrowerId = await ctx.db.insert("users", {
      identity: "https://clerk.test|user_borrower",
      alias: "Borrower",
      avatar: 1,
      trusted: false,
      role: "user",
    });
    const toolId = await ctx.db.insert("tools", {
      ownerId: lenderId,
      name: "Drill",
      search: "drill",
      category: "Power tools",
      condition: "Good",
      description: "Cordless drill",
      revision: 1,
      scheduleRevision: 1,
      active: true,
    });
    const loanId = await ctx.db.insert("loans", {
      toolId,
      lenderId,
      borrowerId,
      title: "Drill",
      category: "Power tools",
      start: "2027-06-01",
      end: "2027-06-02",
      status: overdue ? "approved" : "pending",
      revision: 1,
      updatedAt: Date.now(),
    });
    const eventId = await ctx.db.insert("outbox", {
      loanId,
      recipientId: lenderId,
      kind: "request.created",
      revision: 1,
      state: "queued",
      attempt: 0,
      nextAttemptAt: Date.now(),
    });
    return { lenderId, borrowerId, loanId, eventId };
  });
  if (overdue) {
    const ref = await t.run((ctx) =>
      ctx.db.insert("reminderRefs", { loanId: ids.loanId, day: "2027-06-08" }),
    );
    await t.mutation(internal.automation.remind, {
      ref,
      boardDate: "2027-06-08",
      template: "overdue",
    });
  } else
    await t.mutation(internal.automation.deliver, {
      eventId: ids.eventId,
      template: "created",
    });
  const jobs = await t.run((ctx) => ctx.db.query("emailJobs").take(10));
  return { t, ...ids, jobs };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-06-08T10:00:00Z"));
  vi.stubEnv("EMAIL_ENABLED", "true");
  vi.stubEnv("GMAIL_USER", "sender@gmail.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "test-only-password");
  vi.stubEnv("CLERK_SECRET_KEY", "test-only-key");
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://clerk.test");
  vi.stubEnv("APP_URL", "https://lendloop.example");
  smtp.sendMail
    .mockReset()
    .mockResolvedValue({ accepted: ["owner@example.com"], rejected: [] });
  smtp.verify.mockReset().mockResolvedValue(true);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(clerkUser))),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Gmail delivery", () => {
  it("enqueues once per receipt, sends to the verified recipient, and suppresses repeats", async () => {
    const f = await setup();
    await f.t.mutation(internal.automation.deliver, {
      eventId: f.eventId,
      template: "created",
    });
    expect(
      await f.t.run((ctx) => ctx.db.query("emailJobs").take(10)),
    ).toHaveLength(1);
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    expect(smtp.sendMail).toHaveBeenCalledTimes(1);
    expect(smtp.sendMail.mock.calls[0][0]).toMatchObject({
      to: { address: "owner@example.com" },
      subject: "LendLoop: New borrow request",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.clerk.com/v1/users/user_owner",
      expect.anything(),
    );
    expect(
      await f.t.run((ctx) => ctx.db.get("emailJobs", f.jobs[0]._id)),
    ).toMatchObject({ state: "accepted", code: "SMTP_ACCEPTED" });
  });
  it("keeps logged notifications working with email disabled; never backfills old receipts", async () => {
    vi.stubEnv("EMAIL_ENABLED", "false");
    const f = await setup();
    expect(f.jobs).toHaveLength(0);
    vi.stubEnv("EMAIL_ENABLED", "true");
    await f.t.mutation(internal.automation.deliver, {
      eventId: f.eventId,
      template: "created",
    });
    expect(
      await f.t.run((ctx) => ctx.db.query("emailJobs").take(10)),
    ).toHaveLength(0);
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
  it("refuses unverified emails without exposing the address in its failure record", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          ...clerkUser,
          email_addresses: [
            {
              ...clerkUser.email_addresses[0],
              verification: { status: "unverified" },
            },
          ],
        }),
      ),
    );
    const f = await setup();
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    expect(smtp.sendMail).not.toHaveBeenCalled();
    expect(
      await f.t.run((ctx) => ctx.db.get("emailJobs", f.jobs[0]._id)),
    ).toMatchObject({ state: "failed", code: "EMAIL_PREPARATION_FAILED" });
  });
  it("holds uncertain SMTP outcomes for reconciliation instead of sending twice", async () => {
    smtp.sendMail.mockRejectedValue(
      new Error("Connection lost after submission"),
    );
    const f = await setup();
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    expect(smtp.sendMail).toHaveBeenCalledTimes(1);
    expect(
      await f.t.run((ctx) => ctx.db.get("emailJobs", f.jobs[0]._id)),
    ).toMatchObject({ state: "uncertain" });
    await f.t.mutation(internal.emailJobs.reconcile, {
      jobId: f.jobs[0]._id,
      resolution: "confirmed_sent",
    });
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    expect(smtp.sendMail).toHaveBeenCalledTimes(1);
  });
  it("reclaims a pre-send lease but never automatically resends a sending lease", async () => {
    const f = await setup();
    const jobId = f.jobs[0]._id;
    const first = (await f.t.mutation(internal.emailJobs.claim, { jobId }))!;
    expect(await f.t.mutation(internal.emailJobs.claim, { jobId })).toBeNull();
    vi.setSystemTime(Date.now() + 120001);
    await f.t.mutation(internal.emailJobs.recover, {
      jobId,
      token: first.token,
    });
    const second = (await f.t.mutation(internal.emailJobs.claim, { jobId }))!;
    expect(
      await f.t.mutation(internal.emailJobs.startSending, {
        jobId,
        token: first.token,
      }),
    ).toBe(false);
    expect(
      await f.t.mutation(internal.emailJobs.startSending, {
        jobId,
        token: second.token,
      }),
    ).toBe(true);
    vi.setSystemTime(Date.now() + 120001);
    await f.t.mutation(internal.emailJobs.recover, {
      jobId,
      token: second.token,
    });
    expect(
      await f.t.run((ctx) => ctx.db.get("emailJobs", jobId)),
    ).toMatchObject({ state: "uncertain" });
  });
  it("suppresses an overdue email if return wins the race during address lookup", async () => {
    const f = await setup(true);
    vi.mocked(fetch).mockImplementation(async () => {
      await f.t.run((ctx) =>
        ctx.db.patch("loans", f.loanId, { status: "returned" }),
      );
      return new Response(JSON.stringify(clerkUser));
    });
    await f.t.action(internal.email.send, { jobId: f.jobs[0]._id });
    expect(smtp.sendMail).not.toHaveBeenCalled();
    expect(
      await f.t.run((ctx) => ctx.db.get("emailJobs", f.jobs[0]._id)),
    ).toMatchObject({ state: "skipped" });
  });
  it("checks Gmail credentials without sending a message", async () => {
    const t = convexTest(schema, modules);
    expect(await t.action(internal.email.check, {})).toEqual({
      ready: true,
      code: "GMAIL_CONNECTED",
    });
    expect(smtp.verify).toHaveBeenCalledOnce();
    expect(smtp.sendMail).not.toHaveBeenCalled();
  });
});

it("renders all seven templates and validates identity, email and links", () => {
  for (const kind of [
    "request.created",
    "request.approved",
    "request.declined",
    "request.cancelled",
    "request.expired",
    "loan.returned",
    "overdue",
  ]) {
    const message = emailMessage(
      kind,
      { title: "Drill", start: "2027-06-10", end: "2027-06-12" },
      "https://lendloop.example",
    );
    expect(message.text).toContain("Drill");
    expect(message.text).toContain("2027-06-10 to 2027-06-12");
  }
  expect(
    clerkSubject("https://clerk.test|user_abc", "https://clerk.test"),
  ).toBe("user_abc");
  expect(() =>
    clerkSubject("https://evil.test|user_abc", "https://clerk.test"),
  ).toThrow();
  expect(() =>
    verifiedEmail({ ...clerkUser, primary_email_address_id: "someone-else" }),
  ).toThrow();
  expect(() =>
    emailMessage(
      "overdue",
      { title: "", start: "", end: "" },
      "https://user:pass@evil.test",
    ),
  ).toThrow();
});
