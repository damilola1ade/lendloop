"use client";
import { useState, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { categories } from "../../shared/domain";
import { useApplicationData } from "./use-application-data";
import type { Tool, Loan, Page, Member } from "@/lib/types";
import { Shell } from "@/components/shell";
import { CatalogView, Empty, type Filters } from "./catalog";
import { WorkspaceView, type Decision } from "./workspace";
import { ApplicationDialogs, type Prompt } from "./application-dialogs";

export function ApplicationContent({ account }: { account?: Member }) {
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
  const { loans, lenders, day } = data;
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
      <ApplicationDialogs
        account={account}
        page={page}
        creating={creating}
        toolId={toolId}
        linkedLoan={linkedLoan}
        data={data}
        prompt={prompt}
        setPrompt={setPrompt}
        decide={decide}
        saved={() => setNotice("Changes saved.")}
      />
    </Shell>
  );
}
