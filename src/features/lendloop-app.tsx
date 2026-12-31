"use client";
import { useState, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";
import { categories } from "../../shared/domain";
import { MemberSession } from "./member-session";
import {
  useApplicationData,
  toolId as asToolId,
  loanId,
  userId,
} from "./use-application-data";
import type { Tool, Loan, Lender, Page, Member } from "@/lib/types";
import { period } from "@/lib/types";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { CatalogView, Empty, type Filters } from "./catalog";
import { WorkspaceView, LoanActions, type Decision } from "./workspace";
import {
  Modal,
  Intro,
  ListingForm,
  ToolDetail,
  Confirmation,
  LoanDetail,
} from "./dialogs";
type Prompt =
  | { kind: "remove"; tool: Tool }
  | { kind: "trust"; lender: Lender }
  | { kind: "decision"; loan: Loan; action: Decision }
  | { kind: "loan"; id: string };
export function LendLoopApp() {
  const { user, isLoaded } = useUser();
  const pathname = usePathname();
  if (!isLoaded && pathname !== "/")
    return <p role="status">Loading your account…</p>;
  if (!user && pathname !== "/")
    return <p role="status">Redirecting to secure sign-in…</p>;
  if (pathname === "/") return <ApplicationContent />;
  return (
    <MemberSession key={user?.id}>
      {(account) => <ApplicationContent account={account} />}
    </MemberSession>
  );
}

function ApplicationContent({ account }: { account?: Member }) {
  const { signOut, openUserProfile } = useClerk();
  const signIn = () => router.push(account ? "/browse" : "/sign-in");
  const router = useRouter(),
    pathname = usePathname(),
    params = useSearchParams();
  const guest = pathname === "/";
  const creating = pathname === "/listings/new";
  const from = params.get("from");
  const rawPage = (guest ? "home" : pathname.split("/")[1]) as Page;
  const page: Page =
    creating &&
    ["browse", "listings", "requests", "incoming", "admin"].includes(from ?? "")
      ? (from as Page)
      : creating
        ? "browse"
        : rawPage;
  const [prompt, setPrompt] = useState<Prompt | null>(null),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const viewer = account;
  const category = categories.find((c) => c === params.get("category"));
  const filters: Filters = {
    search: params.get("q") ?? "",
    category,
    available: params.get("available") === "true",
  };
  const options =
    page === "admin"
      ? ["All loans", "Listings", "Lenders", "Users"]
      : ["All", "Pending", "Approved", "Overdue", "History"];
  const requestedTab = params.get("tab");
  const tab =
    requestedTab && options.includes(requestedTab) ? requestedTab : options[0];
  const change = (f: Filters) => {
    const next = new URLSearchParams();
    if (f.search) next.set("q", f.search);
    if (f.category) next.set("category", f.category);
    if (f.available) next.set("available", "true");
    router.replace((guest ? "/" : "/browse") + (next.size ? "?" + next : ""), {
      scroll: false,
    });
  };
  const toolId =
    page === "browse" && !creating
      ? pathname.split("/")[2]
      : pathname.endsWith("/edit")
        ? pathname.split("/")[2]
        : undefined;
  const linkedLoan =
    page === "requests" || page === "incoming" ? params.get("loan") : null;
  const data = useApplicationData(
    page,
    tab,
    filters,
    account?.role === "admin",
    toolId,
    linkedLoan ?? undefined,
  );
  const { detail, loans, lenders, day } = data;
  const selectedLoan =
    prompt?.kind === "loan"
      ? loans.find((loan) => loan.id === prompt.id)
      : linkedLoan
        ? data.selectedLoan
        : undefined;
  const closeLoan = () => {
    setPrompt(null);
    if (linkedLoan) {
      const next = new URLSearchParams(params);
      next.delete("loan");
      router.replace("/" + page + (next.size ? "?" + next : ""), {
        scroll: false,
      });
    }
  };
  const close = () =>
    router.push(
      creating
        ? "/" + page
        : pathname.endsWith("/edit")
          ? "/listings"
          : "/browse" + (params.size ? "?" + params : ""),
    );
  const decide = (loan: Loan, action: Decision) =>
    setPrompt({ kind: "decision", loan, action });
  return (
    <Shell
      page={page}
      member={guest ? undefined : viewer}
      pending={data.pending}
      signIn={signIn}
      signOut={() => {
        void signOut({ redirectUrl: "/" });
      }}
      manageAccount={() => openUserProfile()}
    >
      <div role="status" className={notice ? "toast" : "sr-only"}>
        {notice}
      </div>
      {page === "admin" && account?.role !== "admin" ? (
        <main id="main" className="frame workspace">
          <Empty
            title="Access restricted"
            detail="You need an administrator account to open this page."
            action="Browse tools"
            run={() => router.push("/browse")}
          />
        </main>
      ) : guest || page === "browse" ? (
        <CatalogView
          loading={data.loading}
          guest={guest}
          tools={data.tools}
          more={data.more}
          filters={filters}
          change={change}
          signIn={signIn}
          detailHref={(id) =>
            "/browse/" + id + (params.size ? "?" + params : "")
          }
        />
      ) : (
        <WorkspaceView
          page={page as Exclude<Page, "home" | "browse">}
          tools={data.tools.filter((tool): tool is Tool => "id" in tool)}
          loading={data.loading}
          more={data.more}
          loans={loans}
          lenders={lenders}
          day={day}
          tab={tab}
          setTab={(next) =>
            router.replace("/" + page + "?tab=" + encodeURIComponent(next))
          }
          remove={(tool) => setPrompt({ kind: "remove", tool })}
          trust={(lender) => setPrompt({ kind: "trust", lender })}
          decide={decide}
          viewLoan={(loan) => setPrompt({ kind: "loan", id: loan.id })}
        />
      )}
      {(creating || (pathname.endsWith("/edit") && detail?.own)) && (
        <ListingForm
          key={pathname}
          tool={creating ? undefined : (detail ?? undefined)}
          close={close}
          save={async (listing, commandId) => {
            await data.save({
              ...listing,
              commandId,
              ...(!creating && detail
                ? { id: asToolId(detail.id), revision: detail.revision }
                : {}),
            });
            router.push("/listings");
          }}
        />
      )}
      {page === "browse" &&
        toolId &&
        (data.detailLoading ? (
          <Modal close={close}>
            <section className="pad">
              <p role="status">Loading tool…</p>
            </section>
          </Modal>
        ) : detail ? (
          <ToolDetail
            tool={detail}
            close={close}
            edit={() => router.push("/listings/" + detail.id + "/edit")}
            borrow={async (start, end, commandId) => {
              await data.request({
                toolId: asToolId(detail.id),
                start,
                end,
                commandId,
              });
              router.push("/requests");
            }}
          />
        ) : (
          <Modal close={close}>
            <section className="pad">
              <Intro
                title="Tool unavailable"
                description="This listing may have been removed."
              />
              <Button className="action dark" onClick={close}>
                Back to tools
              </Button>
            </section>
          </Modal>
        ))}
      {pathname.endsWith("/edit") &&
        !data.detailLoading &&
        (!detail || !detail.own) && (
          <Modal close={close}>
            <section className="pad">
              <Intro
                title="Listing unavailable"
                description="This listing is no longer available."
              />
            </section>
          </Modal>
        )}
      {(prompt?.kind === "loan" || (linkedLoan && !prompt)) && selectedLoan && (
        <LoanDetail
          loan={selectedLoan}
          day={day}
          scope={page}
          close={closeLoan}
        >
          <LoanActions
            loan={selectedLoan}
            scope={page}
            day={day}
            decide={decide}
          />
        </LoanDetail>
      )}
      {linkedLoan && !prompt && !data.selectedLoan && (
        <Modal close={closeLoan}>
          <section className="pad">
            {data.selectedLoan === undefined ? (
              <p role="status">Loading request…</p>
            ) : (
              <Intro
                title="Request unavailable"
                description="This request is no longer available to your account."
              />
            )}
          </section>
        </Modal>
      )}
      {prompt && prompt.kind !== "loan" && (
        <Confirmation
          close={() => setPrompt(null)}
          title={
            prompt.kind === "remove"
              ? "Remove listing?"
              : prompt.kind === "trust"
                ? prompt.lender.trusted
                  ? "Remove trusted badge?"
                  : "Mark as Trusted Lender?"
                : {
                    approve: "Approve request?",
                    decline: "Decline request?",
                    cancel: "Cancel request?",
                    return: "Confirm return?",
                  }[prompt.action]
          }
          description={
            prompt.kind === "remove"
              ? prompt.tool.name +
                " will disappear from the catalog. Pending requests will be declined."
              : prompt.kind === "trust"
                ? prompt.lender.trusted
                  ? (prompt.lender.id === account?.id
                      ? (viewer?.alias ?? "You")
                      : prompt.lender.alias) +
                    " will no longer have a badge on their listings."
                  : "A Trusted Lender badge will appear beside " +
                    (prompt.lender.id === account?.id
                      ? (viewer?.alias ?? "You")
                      : prompt.lender.alias) +
                    " on their listings. This does not change account permissions."
                : prompt.action === "approve"
                  ? prompt.loan.borrower.alias +
                    " will have " +
                    prompt.loan.title +
                    " reserved for " +
                    period(prompt.loan.start, prompt.loan.end) +
                    ". Conflicting pending requests will be declined."
                  : prompt.action === "return"
                    ? "Only confirm after you’ve received " +
                      prompt.loan.title +
                      " back from " +
                      prompt.loan.borrower.alias +
                      " This will stop reminders for this loan."
                    : prompt.loan.title +
                      " · " +
                      period(prompt.loan.start, prompt.loan.end)
          }
          action={
            prompt.kind === "remove"
              ? "Remove listing"
              : prompt.kind === "trust"
                ? prompt.lender.trusted
                  ? "Remove badge"
                  : "Mark trusted"
                : prompt.action === "return"
                  ? "Confirm return"
                  : prompt.action[0].toUpperCase() +
                    prompt.action.slice(1) +
                    " request"
          }
          danger={
            prompt.kind === "remove" ||
            (prompt.kind === "decision" &&
              ["cancel", "decline"].includes(prompt.action))
          }
          run={async (commandId) => {
            if (prompt.kind === "remove") {
              await data.remove({
                id: asToolId(prompt.tool.id),
                revision: prompt.tool.revision,
                commandId,
              });
            } else if (prompt.kind === "trust") {
              await data.trust({
                id: userId(prompt.lender.id),
                trusted: !prompt.lender.trusted,
                expected: prompt.lender.trusted,
                commandId,
              });
            } else {
              await data.decide({
                id: loanId(prompt.loan.id),
                revision: prompt.loan.revision,
                action: prompt.action,
                commandId,
              });
            }
            setNotice("Changes saved.");
          }}
        />
      )}
    </Shell>
  );
}
