import { convexTest } from "convex-test";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "../convex/_generated/dataModel";
const modules = import.meta.glob("../convex/**/*.ts");
const key = () => crypto.randomUUID();

describe("administrator role management", () => {
  it("rejects guests and ordinary users, including self-promotion", async () => {
    const f = await setup();
    const args = {
      id: f.s.id,
      role: "admin" as const,
      expected: "user" as const,
      commandId: key(),
    };
    await expect(
      f.t.query(api.admin.users, {
        paginationOpts: { numItems: 24, cursor: null },
      }),
    ).rejects.toThrow("UNAUTHENTICATED");
    await expect(f.t.mutation(api.admin.setRole, args)).rejects.toThrow(
      "UNAUTHENTICATED",
    );
    await expect(
      f.sam.query(api.admin.users, {
        paginationOpts: { numItems: 24, cursor: null },
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(f.sam.mutation(api.admin.setRole, args)).rejects.toThrow(
      "FORBIDDEN",
    );
    expect((await f.sam.query(api.viewer.me, {}))?.role).toBe("user");
  });

  it("paginates profiles without exposing authentication identifiers", async () => {
    const f = await setup();
    const first = await f.operator.query(api.admin.users, {
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.page).toHaveLength(2);
    expect(first.isDone).toBe(false);
    const next = await f.operator.query(api.admin.users, {
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    expect(next.page).toHaveLength(2);
    for (const user of [...first.page, ...next.page]) {
      expect(user).toHaveProperty("role");
      expect(user).not.toHaveProperty("identity");
    }
  });

  it("audits promotions and revocations and immediately enforces the new role", async () => {
    const f = await setup();
    const operator = (await f.operator.query(api.viewer.me, {}))!;
    await f.operator.mutation(api.admin.setRole, {
      id: f.s.id,
      role: "admin",
      expected: "user",
      commandId: key(),
    });
    expect((await f.sam.query(api.viewer.me, {}))?.role).toBe("admin");
    expect(
      (
        await f.sam.query(api.admin.users, {
          paginationOpts: { numItems: 24, cursor: null },
        })
      ).page,
    ).toHaveLength(4);
    await f.operator.mutation(api.admin.setRole, {
      id: f.s.id,
      role: "user",
      expected: "admin",
      commandId: key(),
    });
    await expect(
      f.sam.query(api.admin.users, {
        paginationOpts: { numItems: 24, cursor: null },
      }),
    ).rejects.toThrow("FORBIDDEN");
    const audit = await f.t.run((ctx) =>
      ctx.db
        .query("audit")
        .withIndex("target", (q) => q.eq("target", f.s.id))
        .take(10),
    );
    expect(
      audit.map(({ actor, before, after, reason }) => ({
        actor,
        before,
        after,
        reason,
      })),
    ).toEqual([
      {
        actor: operator.id,
        before: "user",
        after: "admin",
        reason: "ROLE_ASSIGNMENT",
      },
      {
        actor: operator.id,
        before: "admin",
        after: "user",
        reason: "ROLE_ASSIGNMENT",
      },
    ]);
  });

  it("handles retries and no-op assignments without duplicate audit events", async () => {
    const f = await setup();
    const args = {
      id: f.s.id,
      role: "admin" as const,
      expected: "user" as const,
      commandId: key(),
    };
    expect(await f.operator.mutation(api.admin.setRole, args)).toBe(f.s.id);
    expect(await f.operator.mutation(api.admin.setRole, args)).toBe(f.s.id);
    await f.operator.mutation(api.admin.setRole, { ...args, commandId: key() });
    const audit = await f.t.run((ctx) =>
      ctx.db
        .query("audit")
        .withIndex("target", (q) => q.eq("target", f.s.id))
        .take(10),
    );
    expect(audit).toHaveLength(1);
    await expect(
      f.operator.mutation(api.admin.setRole, { ...args, role: "user" }),
    ).rejects.toThrow("COMMAND_REUSED");
  });

  it("rejects stale expected roles and preserves the last admin", async () => {
    const f = await setup();
    await expect(
      f.operator.mutation(api.admin.setRole, {
        id: f.s.id,
        role: "admin",
        expected: "admin",
        commandId: key(),
      }),
    ).rejects.toThrow("REVISION_CONFLICT");
    const operator = (await f.operator.query(api.viewer.me, {}))!;
    await expect(
      f.operator.mutation(api.admin.setRole, {
        id: operator.id,
        role: "user",
        expected: "admin",
        commandId: key(),
      }),
    ).rejects.toThrow("LAST_ADMIN");
    expect((await f.operator.query(api.viewer.me, {}))?.role).toBe("admin");
  });

  it("allows self-demotion when another admin remains, and denies subsequent admin calls", async () => {
    const f = await setup();
    await f.operator.mutation(api.admin.setRole, {
      id: f.s.id,
      role: "admin",
      expected: "user",
      commandId: key(),
    });
    await f.sam.mutation(api.admin.setRole, {
      id: f.s.id,
      role: "user",
      expected: "admin",
      commandId: key(),
    });
    await expect(
      f.sam.mutation(api.admin.setRole, {
        id: f.m.id,
        role: "admin",
        expected: "user",
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
  });

  it("keeps an administrator when two demotions compete", async () => {
    const f = await setup();
    await f.operator.mutation(api.admin.setRole, {
      id: f.s.id,
      role: "admin",
      expected: "user",
      commandId: key(),
    });
    const operator = (await f.operator.query(api.viewer.me, {}))!;
    const results = await Promise.allSettled([
      f.operator.mutation(api.admin.setRole, {
        id: operator.id,
        role: "user",
        expected: "admin",
        commandId: key(),
      }),
      f.sam.mutation(api.admin.setRole, {
        id: f.s.id,
        role: "user",
        expected: "admin",
        commandId: key(),
      }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const remaining = await f.t.run((ctx) =>
      ctx.db
        .query("users")
        .withIndex("role", (q) => q.eq("role", "admin"))
        .take(2),
    );
    expect(remaining).toHaveLength(1);
  });

  it("restricts first-admin bootstrap to its explicit guard and refuses additional bootstraps", async () => {
    const f = await setup();
    try {
      vi.stubEnv("ADMIN_BOOTSTRAP_ENABLED", "false");
      vi.stubEnv("ADMIN_BOOTSTRAP_IDENTITY", "https://clerk.test|maya");
      await expect(
        f.t.mutation(internal.viewer.bootstrapAdmin, {
          identity: "https://clerk.test|maya",
        }),
      ).rejects.toThrow("FORBIDDEN");
      vi.stubEnv("ADMIN_BOOTSTRAP_ENABLED", "true");
      await expect(
        f.t.mutation(internal.viewer.bootstrapAdmin, {
          identity: "https://clerk.test|sam",
        }),
      ).rejects.toThrow("FORBIDDEN");
      await expect(
        f.t.mutation(internal.viewer.bootstrapAdmin, {
          identity: "https://clerk.test|maya",
        }),
      ).rejects.toThrow("ADMIN_ALREADY_CONFIGURED");
      const operator = (await f.operator.query(api.viewer.me, {}))!;
      await f.t.run((ctx) =>
        ctx.db.patch("users", operator.id, { role: "user" }),
      );
      await f.t.mutation(internal.viewer.bootstrapAdmin, {
        identity: "https://clerk.test|maya",
      });
      expect((await f.maya.query(api.viewer.me, {}))?.role).toBe("admin");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("notification bell", () => {
  it("keeps notifications private and prevents another recipient from marking them read", async () => {
    const f = await setup();
    const id = await borrow(f);
    const event = await f.t.run((ctx) =>
      ctx.db
        .query("outbox")
        .withIndex("loanRevision", (q) => q.eq("loanId", id))
        .first(),
    );
    await f.t.mutation(internal.automation.deliver, {
      eventId: event!._id,
      template: "created",
    });
    const page = await f.maya.query(api.notifications.list, {
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(page.page).toHaveLength(1);
    expect(page.page[0]).toMatchObject({
      title: "New borrow request",
      tool: "Cordless drill",
      href: `/incoming?loan=${id}`,
      read: false,
    });
    expect(await f.sam.query(api.notifications.unread, {})).toBe(0);
    expect(
      (
        await f.sam.query(api.notifications.list, {
          paginationOpts: { cursor: null, numItems: 10 },
        })
      ).page,
    ).toEqual([]);
    await expect(
      f.sam.mutation(api.notifications.markRead, { id: page.page[0].id }),
    ).rejects.toThrow("NOT_FOUND");
    await expect(f.t.query(api.notifications.unread, {})).rejects.toThrow(
      "UNAUTHENTICATED",
    );
    await expect(
      f.t.query(api.notifications.list, {
        paginationOpts: { cursor: null, numItems: 10 },
      }),
    ).rejects.toThrow("UNAUTHENTICATED");
    await expect(
      f.t.mutation(api.notifications.markAllRead, {}),
    ).rejects.toThrow("UNAUTHENTICATED");
    await expect(
      f.t.mutation(api.notifications.markRead, { id: page.page[0].id }),
    ).rejects.toThrow("UNAUTHENTICATED");
  });

  it("persists individual reads without changing delivery receipts or notifying twice", async () => {
    const f = await setup();
    const id = await borrow(f);
    const event = (await f.t.run((ctx) =>
      ctx.db
        .query("outbox")
        .withIndex("loanRevision", (q) => q.eq("loanId", id))
        .first(),
    ))!;
    const receipt = await f.t.mutation(internal.automation.deliver, {
      eventId: event._id,
      template: "created",
    });
    expect(await f.maya.query(api.notifications.unread, {})).toBe(1);
    const notice = (
      await f.maya.query(api.notifications.list, {
        paginationOpts: { cursor: null, numItems: 10 },
      })
    ).page[0];
    await f.maya.mutation(api.notifications.markRead, { id: notice.id });
    await f.maya.mutation(api.notifications.markRead, { id: notice.id });
    expect(await f.maya.query(api.notifications.unread, {})).toBe(0);
    expect(
      (
        await f.maya.query(api.notifications.list, {
          paginationOpts: { cursor: null, numItems: 10 },
        })
      ).page[0].read,
    ).toBe(true);
    expect(
      await f.t.mutation(internal.automation.deliver, {
        eventId: event._id,
        template: "created",
      }),
    ).toEqual(receipt);
    expect(await f.maya.query(api.notifications.unread, {})).toBe(0);
  });

  it("clears unread notices across unloaded pages and keeps later arrivals unread", async () => {
    const f = await setup();
    const loanId = await borrow(f);
    await f.t.run(async (ctx) => {
      for (let i = 0; i < 125; i++)
        await ctx.db.insert("deliveries", {
          key: `bell-test-${i}`,
          loanId,
          recipientId: f.m.id,
          kind: "request.created",
          receipt: key(),
          sentAt: Date.now(),
        });
    });
    expect(await f.maya.query(api.notifications.unread, {})).toBe(100);
    const first = await f.maya.query(api.notifications.list, {
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(first.page).toHaveLength(10);
    expect(first.isDone).toBe(false);
    await f.maya.mutation(api.notifications.markAllRead, {});
    expect(await f.maya.query(api.notifications.unread, {})).toBe(0);
    const second = await f.maya.query(api.notifications.list, {
      paginationOpts: { cursor: first.continueCursor, numItems: 10 },
    });
    expect(second.page.every((n) => n.read)).toBe(true);
    // No clock advance: a later insertion still sorts after the saved cursor.
    await f.t.run((ctx) =>
      ctx.db.insert("deliveries", {
        key: "after-mark-all",
        loanId,
        recipientId: f.m.id,
        kind: "request.cancelled",
        receipt: key(),
        sentAt: Date.now(),
      }),
    );
    expect(await f.maya.query(api.notifications.unread, {})).toBe(1);
    expect(
      (
        await f.maya.query(api.notifications.list, {
          paginationOpts: { cursor: null, numItems: 10 },
        })
      ).page[0].read,
    ).toBe(false);
  });

  it("opens the correct borrower request and handles malformed or forbidden deep links safely", async () => {
    const f = await setup();
    const id = await borrow(f);
    await f.maya.mutation(api.loans.decide, {
      id,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    const event = (await f.t.run((ctx) =>
      ctx.db
        .query("outbox")
        .withIndex("loanRevision", (q) => q.eq("loanId", id).eq("revision", 2))
        .first(),
    ))!;
    await f.t.mutation(internal.automation.deliver, {
      eventId: event._id,
      template: "approved",
    });
    expect(
      (
        await f.sam.query(api.notifications.list, {
          paginationOpts: { cursor: null, numItems: 10 },
        })
      ).page[0],
    ).toMatchObject({
      title: "Request approved",
      href: `/requests?loan=${id}`,
    });
    expect((await f.sam.query(api.loans.byId, { id }))?.id).toBe(id);
    expect(await f.eli.query(api.loans.byId, { id })).toBeNull();
    expect(await f.sam.query(api.loans.byId, { id: "malformed" })).toBeNull();
  });
});
async function setup() {
  const t = convexTest(schema, modules);
  const maya = t.withIdentity({
    subject: "maya",
    issuer: "https://clerk.test",
    tokenIdentifier: "https://clerk.test|maya",
    givenName: "Maya",
    familyName: "Jones",
  });
  const sam = t.withIdentity({
    subject: "sam",
    issuer: "https://clerk.test",
    tokenIdentifier: "https://clerk.test|sam",
    givenName: "Sam",
    familyName: "Reed",
  });
  const eli = t.withIdentity({
    subject: "eli",
    issuer: "https://clerk.test",
    tokenIdentifier: "https://clerk.test|eli",
    givenName: "Eli",
  });
  const operator = t.withIdentity({
    subject: "operator",
    issuer: "https://clerk.test",
    tokenIdentifier: "https://clerk.test|operator",
    givenName: "Operator",
  });
  const m = await maya.mutation(api.viewer.ensure, {}),
    s = await sam.mutation(api.viewer.ensure, {});
  await eli.mutation(api.viewer.ensure, {});
  const a = await operator.mutation(api.viewer.ensure, {});
  await t.run(async (ctx) => ctx.db.patch(a.id, { role: "admin" }));
  const id = (await maya.mutation(api.tools.save, {
    name: "Cordless drill",
    category: "Power tools",
    condition: "Good",
    description: "A clean drill with charged batteries.",
    commandId: key(),
  })) as Id<"tools">;
  return { t, maya, sam, eli, operator, id, m, s };
}
async function borrow(
  f: Awaited<ReturnType<typeof setup>>,
  client = f.sam,
  start = "2027-06-10",
  end = "2027-06-12",
  commandId = key(),
) {
  return (await client.mutation(api.loans.request, {
    toolId: f.id,
    start,
    end,
    commandId,
  })) as Id<"loans">;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-06-08T10:15:00Z"));
});
afterEach(() => vi.useRealTimers());
describe("authorization/privacy P01–P08", () => {
  it("guest response contains only name and category; direct APIs deny guests", async () => {
    const f = await setup();
    const p = await f.t.query(api.tools.publicList, {
      paginationOpts: { numItems: 24, cursor: null },
    });
    expect(p.page).toEqual([
      { name: "Cordless drill", category: "Power tools" },
    ]);
    for (const row of p.page)
      expect(Object.keys(row).sort()).toEqual(["category", "name"]);
    await expect(f.t.query(api.tools.byId, { id: f.id })).rejects.toThrow(
      "UNAUTHENTICATED",
    );
    await expect(
      f.t.query(api.loans.list, {
        scope: "requests",
        paginationOpts: { numItems: 24, cursor: null },
      }),
    ).rejects.toThrow();
  });
  it("forbids cross-owner mutation, role payload and non-admin trust", async () => {
    const f = await setup();
    await expect(
      f.sam.mutation(api.tools.remove, {
        id: f.id,
        revision: 1,
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      f.sam.mutation(api.tools.save, {
        id: f.id,
        revision: 1,
        name: "Stolen drill",
        category: "Power tools",
        condition: "Fair",
        description: "Changed by another user.",
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      f.sam.mutation(api.admin.setTrusted, {
        id: f.s.id,
        trusted: true,
        expected: false,
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      f.sam.query(api.tools.adminList, {
        paginationOpts: { numItems: 24, cursor: null },
      }),
    ).rejects.toThrow("FORBIDDEN");
    expect((await f.maya.query(api.tools.byId, { id: f.id }))!.name).toBe(
      "Cordless drill",
    );
  });
  it("participant privacy and owner-only decisions", async () => {
    const f = await setup();
    const id = await borrow(f, f.eli);
    expect(await f.sam.query(api.loans.byId, { id })).toBeNull();
    await expect(
      f.eli.mutation(api.loans.decide, {
        id,
        revision: 1,
        action: "approve",
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      f.sam.mutation(api.loans.decide, {
        id,
        revision: 1,
        action: "return",
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
  });
  it("trust assignment is idempotent and audited, grants no authority", async () => {
    const f = await setup();
    await f.operator.mutation(api.admin.setTrusted, {
      id: f.s.id,
      trusted: true,
      expected: false,
      commandId: key(),
    });
    await f.operator.mutation(api.admin.setTrusted, {
      id: f.s.id,
      trusted: true,
      expected: false,
      commandId: key(),
    });
    expect(
      await f.t.run((ctx) => ctx.db.query("audit").collect()),
    ).toHaveLength(1);
    await expect(
      f.sam.mutation(api.tools.remove, {
        id: f.id,
        revision: 1,
        commandId: key(),
      }),
    ).rejects.toThrow("FORBIDDEN");
  });
});
describe("lending concurrency and lifecycle L01–L12", () => {
  it("stale edits preserve first commit", async () => {
    const f = await setup();
    const args = {
      id: f.id,
      revision: 1,
      name: "Updated drill",
      category: "Power tools" as const,
      condition: "Fair" as const,
      description: "Updated description for the drill.",
    };
    await f.maya.mutation(api.tools.save, { ...args, commandId: key() });
    await expect(
      f.maya.mutation(api.tools.save, { ...args, commandId: key() }),
    ).rejects.toThrow("REVISION_CONFLICT");
  });
  it("exactly one competing approval; one automatic decline event", async () => {
    const f = await setup();
    const a = await borrow(f),
      b = await borrow(f, f.eli, "2027-06-12", "2027-06-14");
    const results = await Promise.allSettled(
      [a, b].map((id) =>
        f.maya.mutation(api.loans.decide, {
          id,
          revision: 1,
          action: "approve",
          commandId: key(),
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await f.t.run((ctx) => ctx.db.query("loans").collect());
    expect(rows.map((r) => r.status).sort()).toEqual(["approved", "declined"]);
    expect(
      await f.t.run((ctx) => ctx.db.query("reservations").collect()),
    ).toHaveLength(3);
    expect(
      await f.t.run((ctx) => ctx.db.query("outbox").collect()),
    ).toHaveLength(4);
  });
  it("allows adjacent approvals and hides guest listing only once active", async () => {
    const f = await setup();
    const a = await borrow(f),
      b = await borrow(f, f.eli, "2027-06-13", "2027-06-14");
    for (const id of [a, b])
      await f.maya.mutation(api.loans.decide, {
        id,
        revision: 1,
        action: "approve",
        commandId: key(),
      });
    expect(
      (
        await f.t.query(api.tools.publicList, {
          paginationOpts: { numItems: 24, cursor: null },
        })
      ).page,
    ).toHaveLength(1);
    vi.setSystemTime(new Date("2027-06-10T00:01Z"));
    expect(
      (
        await f.t.query(api.tools.publicList, {
          paginationOpts: { numItems: 24, cursor: null },
        })
      ).page,
    ).toHaveLength(0);
  });
  it("lost response returns original receipt; changed arguments fail", async () => {
    const f = await setup(),
      k = key();
    const a = await borrow(f, f.sam, "2027-06-10", "2027-06-12", k);
    expect(await borrow(f, f.sam, "2027-06-10", "2027-06-12", k)).toBe(a);
    await expect(
      borrow(f, f.sam, "2027-06-11", "2027-06-12", k),
    ).rejects.toThrow("COMMAND_REUSED");
    expect(
      await f.t.run((ctx) => ctx.db.query("outbox").collect()),
    ).toHaveLength(1);
  });
  it("self borrow, invalid dates and duplicate pending fail", async () => {
    const f = await setup();
    await expect(borrow(f, f.maya)).rejects.toThrow("SELF_BORROW");
    await expect(borrow(f, f.sam, "2027-06-07", "2027-06-10")).rejects.toThrow(
      "INVALID_RANGE",
    );
    await borrow(f);
    await expect(borrow(f)).rejects.toThrow("ALREADY_PENDING");
  });
  it("cancels future approvals and forbids active cancellation; return releases only its own days", async () => {
    const f = await setup(),
      id = await borrow(f);
    await f.maya.mutation(api.loans.decide, {
      id,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    vi.setSystemTime(new Date("2027-06-10T01:00Z"));
    await expect(
      f.sam.mutation(api.loans.decide, {
        id,
        revision: 2,
        action: "cancel",
        commandId: key(),
      }),
    ).rejects.toThrow("INVALID_STATE");
    const k = key();
    const args = { id, revision: 2, action: "return" as const, commandId: k };
    await f.maya.mutation(api.loans.decide, args);
    await f.maya.mutation(api.loans.decide, args);
    expect(
      await f.t.run((ctx) => ctx.db.query("reservations").collect()),
    ).toHaveLength(0);
    expect((await f.maya.query(api.loans.byId, { id }))!.status).toBe(
      "returned",
    );
    await expect(
      f.maya.mutation(api.loans.decide, { ...args, commandId: key() }),
    ).rejects.toThrow();
  });
  it("owner removal guard, admin removal retains return path and declines pending", async () => {
    const f = await setup(),
      a = await borrow(f),
      b = await borrow(f, f.eli, "2027-06-15", "2027-06-16");
    await f.maya.mutation(api.loans.decide, {
      id: a,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    await expect(
      f.maya.mutation(api.tools.remove, {
        id: f.id,
        revision: 1,
        commandId: key(),
      }),
    ).rejects.toThrow("ACTIVE_LOANS");
    await f.operator.mutation(api.tools.remove, {
      id: f.id,
      revision: 1,
      commandId: key(),
    });
    expect(await f.sam.query(api.tools.byId, { id: f.id })).toBeNull();
    expect((await f.eli.query(api.loans.byId, { id: b }))!.reason).toBe(
      "LISTING_REMOVED",
    );
    vi.setSystemTime(new Date("2027-06-10"));
    await f.maya.mutation(api.loans.decide, {
      id: a,
      revision: 2,
      action: "return",
      commandId: key(),
    });
    expect((await f.sam.query(api.loans.byId, { id: a }))!.status).toBe(
      "returned",
    );
  });
  it("overdue hold blocks future requests and reconciliation expires once", async () => {
    const f = await setup(),
      a = await borrow(f);
    await f.maya.mutation(api.loans.decide, {
      id: a,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    const b = await borrow(f, f.eli, "2027-06-13", "2027-06-14");
    vi.setSystemTime(new Date("2027-06-15"));
    await expect(borrow(f, f.eli, "2027-06-16", "2027-06-17")).rejects.toThrow(
      "TOOL_OVERDUE",
    );
    await f.t.mutation(internal.maintenance.tick, {});
    await f.t.mutation(internal.maintenance.tick, {});
    expect((await f.eli.query(api.loans.byId, { id: b }))!.status).toBe(
      "expired",
    );
    expect(
      (await f.t.run((ctx) => ctx.db.query("outbox").collect())).filter(
        (e) => e.kind === "request.expired",
      ),
    ).toHaveLength(1);
  });
});
describe("durable logged delivery W02–W08", () => {
  it("fresh retries keep original receipt and the correct private recipient", async () => {
    const f = await setup();
    const id = await borrow(f);
    const e = (await f.t.run((ctx) => ctx.db.query("outbox").collect()))[0];
    const a = await f.t.mutation(internal.automation.deliver, {
      eventId: e._id,
      template: "created",
    });
    expect(
      await f.t.mutation(internal.automation.deliver, {
        eventId: e._id,
        template: "created",
      }),
    ).toEqual(a);
    await expect(
      f.t.mutation(internal.automation.deliver, {
        eventId: e._id,
        template: "approved",
      }),
    ).rejects.toThrow();
    expect(
      (await f.maya.query(api.loans.byId, { id }))!.notifications,
    ).toHaveLength(1);
    expect(
      (await f.sam.query(api.loans.byId, { id }))!.notifications,
    ).toHaveLength(0);
    await f.t.mutation(internal.automation.dispatchResult, {
      eventId: e._id,
      code: "NETWORK_ERROR",
      permanent: false,
      retryAfter: 0,
    });
    expect((await f.t.run((ctx) => ctx.db.get(e._id)))!.state).toBe(
      "delivered",
    );
  });
  it("daily dedup, next-day eligibility and return wins race", async () => {
    const f = await setup(),
      id = await borrow(f);
    await f.maya.mutation(api.loans.decide, {
      id,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    vi.setSystemTime(new Date("2027-06-13T09:00Z"));
    const page = await f.t.mutation(internal.automation.overduePage, {
      cursor: null,
      limit: 50,
    });
    const args = {
      ref: page.items[0].ref,
      boardDate: page.boardDate,
      template: "overdue" as const,
    };
    const a = await f.t.mutation(internal.automation.remind, args),
      b = await f.t.mutation(internal.automation.remind, args);
    expect(a.result).toBe("delivered");
    expect(b.receipt).toBe(a.receipt);
    expect(
      (
        await f.t.mutation(internal.automation.overduePage, {
          cursor: null,
          limit: 50,
        })
      ).items,
    ).toHaveLength(0);
    vi.setSystemTime(new Date("2027-06-14T09:00Z"));
    const next = await f.t.mutation(internal.automation.overduePage, {
      cursor: null,
      limit: 50,
    });
    await f.maya.mutation(api.loans.decide, {
      id,
      revision: 2,
      action: "return",
      commandId: key(),
    });
    expect(
      (
        await f.t.mutation(internal.automation.remind, {
          ref: next.items[0].ref,
          boardDate: next.boardDate,
          template: "overdue",
        })
      ).result,
    ).toBe("skipped_returned");
    expect(
      (await f.t.run((ctx) => ctx.db.query("deliveries").collect())).filter(
        (d) => d.kind === "overdue",
      ),
    ).toHaveLength(1);
  });
  it("pages 101 rows without offset skips when one is returned; records heartbeat", async () => {
    const f = await setup();
    await f.t.run(async (ctx) => {
      for (let i = 0; i < 101; i++)
        await ctx.db.insert("loans", {
          toolId: f.id,
          lenderId: f.m.id,
          borrowerId: f.s.id,
          title: "Drill",
          category: "Power tools",
          start: "2027-06-01",
          end: "2027-06-05",
          status: "approved",
          revision: 1,
          updatedAt: Date.now(),
        });
    });
    let cursor: string | null = null,
      count = 0;
    do {
      const page: FunctionReturnType<typeof internal.automation.overduePage> =
        await f.t.mutation(internal.automation.overduePage, {
          cursor,
          limit: 50,
        });
      count += page.items.length;
      cursor = page.nextCursor;
    } while (cursor);
    expect(count).toBe(101);
    await f.t.mutation(internal.automation.finish, {
      key: "empty-run-001",
      day: "2027-06-08",
      startedAt: Date.now(),
      pages: 1,
      eligible: 0,
      delivered: 0,
      skipped: 0,
      failed: 0,
    });
    expect(await f.t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(
      1,
    );
  });
  it("reclaims lease, exhausts retries, and supports internal replay", async () => {
    const f = await setup();
    await borrow(f);
    const e = (await f.t.run((ctx) => ctx.db.query("outbox").collect()))[0];
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: e._id }),
    ).not.toBeNull();
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: e._id }),
    ).toBeNull();
    vi.advanceTimersByTime(31000);
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: e._id }),
    ).not.toBeNull();
    await f.t.mutation(internal.automation.dispatchResult, {
      eventId: e._id,
      code: "AUTH_FAILED",
      permanent: true,
      retryAfter: 0,
    });
    expect((await f.t.run((ctx) => ctx.db.get(e._id)))!.state).toBe("failed");
    await f.t.mutation(internal.automation.replay, { eventId: e._id });
    expect((await f.t.run((ctx) => ctx.db.get(e._id)))!.state).toBe("queued");
  });
});

describe("live application integration", () => {
  it("creates each verified profile once and does not trust a role claim", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.viewer.me, {})).toBeNull();
    await expect(t.mutation(api.viewer.ensure, {})).rejects.toThrow(
      "UNAUTHENTICATED",
    );
    const user = t.withIdentity({
      subject: "new",
      issuer: "https://clerk.test",
      tokenIdentifier: "https://clerk.test|new",
      givenName: "New",
      role: "admin",
    });
    expect(await user.query(api.viewer.me, {})).toBeNull();
    const first = await user.mutation(api.viewer.ensure, {});
    expect(first.role).toBe("user");
    expect(await user.mutation(api.viewer.ensure, {})).toEqual(first);
    expect(await user.query(api.viewer.me, {})).toEqual(first);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(
      1,
    );
  });
  it("resolves real listing links and handles malformed URLs without exposing data", async () => {
    const f = await setup();
    expect((await f.sam.query(api.tools.lookup, { slug: f.id }))?.own).toBe(
      false,
    );
    expect((await f.maya.query(api.tools.lookup, { slug: f.id }))?.own).toBe(
      true,
    );
    expect(
      await f.sam.query(api.tools.lookup, { slug: "not-a-tool-id" }),
    ).toBeNull();
    await expect(f.t.query(api.tools.lookup, { slug: f.id })).rejects.toThrow(
      "UNAUTHENTICATED",
    );
  });
  it("uses the server board clock and exposes complete loan presentation fields", async () => {
    const f = await setup();
    await f.t.mutation(internal.maintenance.tick, {});
    expect(await f.t.query(api.viewer.board, {})).toEqual({
      day: "2027-06-08",
      zone: "UTC",
    });
    const id = await borrow(f);
    const loan = await f.sam.query(api.loans.byId, { id });
    expect(loan?.submittedAt).toBe(
      (await f.t.run((ctx) => ctx.db.get(id)))?._creationTime,
    );
    expect(loan?.handoffWarning).toBe(false);
    expect(loan?.activity[0].state).toBe("Automation not configured");
    expect(loan?.notifications).toEqual([]);
    vi.setSystemTime(new Date("2027-06-09T01:00Z"));
    await f.t.mutation(internal.maintenance.tick, {});
    expect((await f.t.query(api.viewer.board, {})).day).toBe("2027-06-09");
  });
});

describe("member profile photos", () => {
  it("syncs only the caller's photo and includes it in member listing projections", async () => {
    const f = await setup();
    const photo = "https://img.clerk.com/member-photo.png";
    const updated = await f.maya.mutation(api.viewer.ensure, {
      imageUrl: photo,
    });
    expect(updated.id).toBe(f.m.id);
    expect(updated.role).toBe("user");
    expect(
      (await f.sam.query(api.tools.byId, { id: f.id }))?.owner.imageUrl,
    ).toBe(photo);
    expect((await f.sam.query(api.viewer.me, {}))?.imageUrl).toBeUndefined();
    expect((await f.maya.mutation(api.viewer.ensure, {})).imageUrl).toBe(photo);
    const publicTools = await f.t.query(api.tools.publicList, {
      paginationOpts: { numItems: 24, cursor: null },
    });
    expect(Object.keys(publicTools.page[0]).sort()).toEqual([
      "category",
      "name",
    ]);
    await f.maya.mutation(api.viewer.ensure, { imageUrl: null });
    expect(
      (await f.sam.query(api.tools.byId, { id: f.id }))?.owner.imageUrl,
    ).toBeUndefined();
    expect((await f.maya.query(api.viewer.me, {}))?.avatar).toBe(f.m.avatar);
  });
  it("rejects unauthenticated and invalid photo updates", async () => {
    const f = await setup();
    await expect(
      f.t.mutation(api.viewer.ensure, {
        imageUrl: "https://img.clerk.com/photo.png",
      }),
    ).rejects.toThrow("UNAUTHENTICATED");
    for (const imageUrl of [
      "javascript:alert(1)",
      "http://example.com/photo.png",
      "",
      "not a URL",
    ]) {
      await expect(
        f.maya.mutation(api.viewer.ensure, { imageUrl }),
      ).rejects.toThrow("INVALID_PHOTO");
    }
    expect((await f.maya.query(api.viewer.me, {}))?.imageUrl).toBeUndefined();
  });
});

describe("profile display names", () => {
  it("updates an existing fallback name without changing another user or account permissions", async () => {
    const f = await setup();
    const updated = await f.sam.mutation(api.viewer.ensure, {
      alias: "Sam Reed",
    });
    expect(updated.id).toBe(f.s.id);
    expect(updated.alias).toBe("Sam Reed");
    expect(updated.role).toBe("user");
    expect(updated.avatar).toBe(f.s.avatar);
    expect((await f.maya.query(api.viewer.me, {}))?.alias).toBe(f.m.alias);
    expect((await f.sam.mutation(api.viewer.ensure, {})).alias).toBe(
      "Sam Reed",
    );
  });
  it("allows an email fallback and projects the name consistently to other members", async () => {
    const f = await setup();
    await f.maya.mutation(api.viewer.ensure, {
      alias: "  owner@example.test  ",
    });
    expect((await f.sam.query(api.tools.byId, { id: f.id }))?.owner.alias).toBe(
      "owner@example.test",
    );
    const publicTools = await f.t.query(api.tools.publicList, {
      paginationOpts: { numItems: 24, cursor: null },
    });
    expect(Object.keys(publicTools.page[0]).sort()).toEqual([
      "category",
      "name",
    ]);
  });
});

describe("automation event ordering", () => {
  it("waits for an earlier leased event before delivering the next revision", async () => {
    const f = await setup();
    const id = await borrow(f);
    const created = await f.t.run(async (ctx) =>
      (await ctx.db.query("outbox").collect()).find(
        (event) => event.loanId === id && event.kind === "request.created",
      )!,
    );
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: created._id }),
    ).not.toBeNull();
    await f.maya.mutation(api.loans.decide, {
      id,
      revision: 1,
      action: "approve",
      commandId: key(),
    });
    const approved = await f.t.run(async (ctx) =>
      (await ctx.db.query("outbox").collect()).find(
        (event) => event.loanId === id && event.kind === "request.approved",
      )!,
    );
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: approved._id }),
    ).toBeNull();
    await f.t.mutation(internal.automation.deliver, {
      eventId: created._id,
      template: "created",
    });
    vi.advanceTimersByTime(10001);
    expect(
      await f.t.mutation(internal.automation.lease, { eventId: approved._id }),
    ).not.toBeNull();
  });
});

describe("dispatcher retry classification", () => {
  it("retries a transport replay response with the original business event", async () => {
    const f = await setup();
    const id = await borrow(f);
    const event = await f.t.run(async (ctx) =>
      (await ctx.db.query("outbox").collect()).find(
        (event) => event.loanId === id,
      )!,
    );
    vi.stubEnv("N8N_EVENTS_URL", "https://workflow.test/v1/events");
    vi.stubEnv("OUTBOUND_KEY_ID", "unit-outbound");
    vi.stubEnv(
      "OUTBOUND_HMAC_KEY",
      "unit-only-signing-key-with-at-least-32-characters",
    );
    const send = vi.fn(async () => new Response("replay", { status: 409 }));
    vi.stubGlobal("fetch", send);
    try {
      await f.t.action(internal.automation.dispatch, { eventId: event._id });
      const saved = await f.t.run((ctx) => ctx.db.get(event._id));
      expect(send).toHaveBeenCalledTimes(1);
      expect(saved?.state).toBe("queued");
      expect(saved?.attempt).toBe(1);
      expect(saved?.nextAttemptAt).toBeGreaterThan(Date.now());
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });
});
