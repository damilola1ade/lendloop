"use client";
import Link from "next/link";
import { useClock } from "@/lib/clock";
import {
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  PenLine,
  ShieldCheck,
  Trash2,
  X,
  BadgeCheck,
} from "lucide-react";
import type { Loan, Tool, Lender, Page } from "@/lib/types";
import { period, activitySummary } from "@/lib/types";
import { statusLabel } from "../../shared/domain";
import { Art, Person, Status, Face } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Empty } from "./catalog";
import { AdminUsers } from "./admin-users";
export type Decision = "approve" | "decline" | "cancel" | "return";
export function LoanActions({
  loan,
  scope,
  day,
  decide,
}: {
  loan: Loan;
  scope: string;
  day: string;
  decide: (l: Loan, a: Decision) => void;
}) {
  return (
    <>
      {scope === "incoming" && loan.status === "pending" && (
        <>
          <Button
            className="action line"
            onClick={() => decide(loan, "decline")}
          >
            <X />
            Decline
          </Button>
          <Button
            className="action yellow"
            onClick={() => decide(loan, "approve")}
          >
            <Check />
            Approve
          </Button>
        </>
      )}
      {scope === "incoming" &&
        loan.status === "approved" &&
        loan.start <= day && (
          <Button
            className="action dark"
            onClick={() => decide(loan, "return")}
          >
            Mark returned
          </Button>
        )}
      {scope === "requests" &&
        (loan.status === "pending" ||
          (loan.status === "approved" && loan.start > day)) && (
          <Button
            className="action line"
            onClick={() => decide(loan, "cancel")}
          >
            Cancel request
          </Button>
        )}
    </>
  );
}
export function WorkspaceView({
  page,
  tools = [],
  loans = [],
  lenders = [],
  day,
  tab,
  setTab,
  more,
  remove,
  trust,
  decide,
  viewLoan,
  loading = false,
  counts,
  now,
}: {
  counts?: Record<string, number>;
  now?: number;
  page: Exclude<Page, "browse" | "home">;
  tools?: Tool[];
  loans?: Loan[];
  lenders?: Lender[];
  day: string;
  tab: string;
  setTab: (s: string) => void;
  more?: () => void;
  remove: (t: Tool) => void;
  trust: (u: Lender) => void;
  decide: (l: Loan, a: Decision) => void;
  viewLoan: (l: Loan) => void;
  loading?: boolean;
}) {
  const realNow = useClock();
  const admin = page === "admin",
    inventory = page === "listings" || (admin && tab === "Listings");
  const options = admin
    ? ["All loans", "Listings", "Lenders", "Users"]
    : ["All", "Pending", "Approved", "Overdue", "History"];
  const visible = loans.filter(
    (l) =>
      ["All", "All loans"].includes(tab) ||
      (tab === "History" && !["pending", "approved"].includes(l.status)) ||
      statusLabel(l, day) === tab,
  );
  return (
    <main id="main" className="frame workspace">
      <div className="workspace-head">
        <h1>
          {
            {
              requests: "My requests",
              incoming: "Incoming requests",
              listings: "My listings",
              admin: "Administration",
            }[page]
          }
        </h1>
        {admin && (
          <span className="role">
            <ShieldCheck size={17} />
            Admin
          </span>
        )}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="view-tabs">
        <div hidden={page === "listings"} className="strip">
          <TabsList variant="line" aria-label="Filter view">
            {options.map((t) => (
              <TabsTrigger key={t} value={t}>
                {t}
                {!admin && counts && <span>{counts[t] ?? 0}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value={tab}>
          {admin && tab === "Users" ? (
            <AdminUsers />
          ) : loading ? (
            <p role="status">Loading…</p>
          ) : inventory ? (
            tools.length ? (
              <ul className="inventory">
                {tools.map((t) => (
                  <li className="inventory-row" key={t.id}>
                    <div className="row-main">
                      <Art tool={t} className="thumb" />
                      <div className="row-info">
                        <div className="row-title">
                          <strong>{t.name}</strong>
                          <Status value={t.status} />
                        </div>
                        <span className="meta">
                          {t.category} · {t.condition}
                          {admin && " · " + t.owner.alias}
                        </span>
                        {!admin && "pending" in t && Number(t.pending) > 0 && (
                          <Link className="pending" href="/incoming">
                            {String(t.pending)} pending request
                            {t.pending === 1 ? "" : "s"}
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="row-buttons">
                      {!admin && (
                        <Button asChild className="action line">
                          <Link href={"/listings/" + t.id + "/edit"}>
                            <PenLine />
                            Edit
                          </Link>
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="delete"
                        aria-label={"Remove " + t.name}
                        onClick={() => remove(t)}
                      >
                        <Trash2 />
                        {admin && "Remove"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                title="No listings yet"
                detail="Add the first tool you’d like to share."
                action="List a tool"
                href="/listings/new?from=listings"
              />
            )
          ) : admin && tab === "Lenders" ? (
            <ul className="lenders">
              {lenders.map((u) => (
                <li key={u.id}>
                  <div>
                    <Person {...u} full />
                    <span>{u.listings} listings</span>
                  </div>
                  <Button
                    className={"action " + (u.trusted ? "line" : "dark")}
                    onClick={() => trust(u)}
                  >
                    {!u.trusted && <BadgeCheck />}
                    {u.trusted ? "Remove badge" : "Mark trusted"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : visible.length ? (
            <ul className="records">
              {visible.map((l) => (
                <li className="request-row" key={l.id}>
                  <div className="request-body">
                    <button className="row-main" onClick={() => viewLoan(l)}>
                      <Art
                        tool={{ name: l.title, category: l.category }}
                        className="thumb"
                      />
                      <span className="row-info">
                        <span className="row-title">
                          <strong>{l.title}</strong>
                          {l.handoffWarning && (
                            <span role="status">
                              An earlier return is overdue. Contact the lender
                              to arrange the handoff.
                            </span>
                          )}
                          <Status value={statusLabel(l, day)} />
                        </span>
                        <span className="row-meta">
                          <span>
                            {admin ? (
                              l.borrower.alias + " from " + l.lender.alias
                            ) : (
                              <>
                                <Face
                                  imageUrl={
                                    (page === "requests"
                                      ? l.lender
                                      : l.borrower
                                    ).imageUrl
                                  }
                                  id={
                                    (page === "requests"
                                      ? l.lender
                                      : l.borrower
                                    ).avatar
                                  }
                                />
                                {(page === "requests" ? "From " : "") +
                                  (page === "requests" ? l.lender : l.borrower)
                                    .alias}
                              </>
                            )}
                          </span>
                          <span>
                            <CalendarDays />
                            {period(l.start, l.end)}
                          </span>
                        </span>
                      </span>
                    </button>
                    <div className="row-buttons">
                      <LoanActions
                        loan={l}
                        scope={page}
                        day={day}
                        decide={decide}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="more"
                        aria-label={"View " + l.title + " request"}
                        onClick={() => viewLoan(l)}
                      >
                        <ChevronRight />
                      </Button>
                    </div>
                  </div>
                  <button className="activity" onClick={() => viewLoan(l)}>
                    <Clock3 />
                    {activitySummary(l, page, now ?? realNow)}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title="No requests here"
              detail="New requests will appear here."
            />
          )}
        </TabsContent>
      </Tabs>
      {more && (
        <Button className="action line load-more" onClick={more}>
          Load more
        </Button>
      )}
    </main>
  );
}
