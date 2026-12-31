"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  LayoutGrid,
  Search,
  SearchX,
  X,
  PackageOpen,
} from "lucide-react";
import { categories, type Listing } from "../../shared/domain";
import type { Tool } from "@/lib/types";
import { Art, Person, Status, categoryIcons } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
export type Filters = {
  search: string;
  category: Listing["category"] | undefined;
  available: boolean;
};
export function Empty({
  title,
  detail,
  action,
  run,
  href,
}: {
  title: string;
  detail: string;
  action?: string;
  run?: () => void;
  href?: string;
}) {
  return (
    <div className="empty">
      <span>{run || href ? <SearchX /> : <PackageOpen />}</span>
      <h2>{title}</h2>
      <p>{detail}</p>
      {action && (
        <Button className="action dark" onClick={run} asChild={!!href}>
          {href ? <Link href={href}>{action}</Link> : action}
        </Button>
      )}
    </div>
  );
}
export function CatalogView({
  guest,
  tools,
  filters,
  change,
  signIn,
  loading = false,
  error = false,
  more,
  detailHref,
  retry,
}: {
  guest: boolean;
  tools: ({ name: string; category: Listing["category"] } | Tool)[];
  filters: Filters;
  change: (f: Filters) => void;
  signIn: () => void;
  loading?: boolean;
  error?: boolean;
  more?: () => void;
  detailHref?: (id: string) => string;
  retry?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,[contenteditable=true],select")
        ) &&
        !document.querySelector(
          "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]",
        )
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, []);
  return (
    <>
      {guest && (
        <section className="hero-shell">
          <div className="frame hero">
            <div className="intro">
              <h1>
                Borrow a tool.
                <br />
                <span>Lend a hand.</span>
              </h1>
              <p>
                Find tools you need and share the ones you own with people in
                your neighborhood.
              </p>
              <Button className="action yellow lead" onClick={signIn}>
                Sign in to lend or borrow <ArrowRight />
              </Button>
            </div>
            <div className="neighbors" aria-hidden />
          </div>
        </section>
      )}
      <main
        id="main"
        className={"frame catalog " + (guest ? "public" : "private")}
      >
        <div className="catalog-head">
          {guest ? <h2>Available tools</h2> : <h1>Browse tools</h1>}
          <div className="lookup">
            <Search aria-hidden size={19} />
            <Input
              ref={input}
              aria-label="Search tools"
              placeholder="Search tools…"
              value={filters.search}
              onChange={(e) => change({ ...filters, search: e.target.value })}
            />
            {filters.search ? (
              <button
                aria-label="Clear search"
                onClick={() => change({ ...filters, search: "" })}
              >
                <X size={18} />
              </button>
            ) : (
              <kbd aria-hidden>/</kbd>
            )}
          </div>
        </div>
        <div className="filter-row">
          <div role="group" aria-label="Tool category" className="chips">
            {(["All tools", ...categories] as const).map((cat) => {
              const Icon =
                cat === "All tools" ? LayoutGrid : categoryIcons[cat];
              return (
                <button
                  key={cat}
                  aria-pressed={cat === (filters.category ?? "All tools")}
                  onClick={() =>
                    change({
                      ...filters,
                      category: cat === "All tools" ? undefined : cat,
                    })
                  }
                >
                  <Icon aria-hidden size={16} />
                  {cat}
                </button>
              );
            })}
          </div>
          {!guest && (
            <label className="available">
              <Switch
                checked={filters.available}
                onCheckedChange={(available) =>
                  change({ ...filters, available })
                }
              />
              Available now
            </label>
          )}
        </div>
        <span className="sr-only" role="status">
          {loading ? "Loading tools" : `${tools.length} tools found`}
        </span>
        {error ? (
          <Empty
            title="Tools couldn’t load"
            detail="Check your connection and try again."
            action="Try again"
            run={retry ?? (() => window.location.reload())}
          />
        ) : loading ? (
          <div className="tool-grid" aria-hidden="true">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="sk-card">
                <span />
                <b />
                <i />
              </div>
            ))}
          </div>
        ) : !tools.length ? (
          <Empty
            title={
              filters.search || filters.category || filters.available
                ? "No matching tools"
                : "No tools available right now"
            }
            detail={
              filters.search || filters.category || filters.available
                ? "Try a different search or choose another category."
                : "New listings will appear here when neighbors add them."
            }
            action={
              filters.search || filters.category || filters.available
                ? "Clear filters"
                : undefined
            }
            run={() =>
              change({ search: "", category: undefined, available: false })
            }
          />
        ) : (
          <ul className="tool-grid">
            {tools.map((tool, i) => (
              <li key={"id" in tool ? tool.id : i}>
                {guest ? (
                  <article className="tool-card guest-card">
                    <Art tool={tool} />
                    <div className="card-copy">
                      <h3>{tool.name}</h3>
                      <p>{tool.category}</p>
                    </div>
                  </article>
                ) : (
                  "id" in tool && (
                    <Link
                      className="tool-card member-card"
                      href={detailHref?.(tool.id) ?? "/browse/" + tool.id}
                    >
                      <Art tool={tool}>
                        <Status value={tool.status} />
                      </Art>
                      <span className="card-copy">
                        <span className="tool-name">{tool.name}</span>
                        <span className="meta">
                          {tool.category} <span>·</span> {tool.condition}
                        </span>
                        <span className="owner">
                          <Person
                            {...tool.owner}
                            alias={tool.own ? "You" : tool.owner.alias}
                          />
                          <ArrowUpRight size={18} aria-hidden />
                        </span>
                      </span>
                    </Link>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
        {more && (
          <Button className="action line load-more" onClick={more}>
            Load more
          </Button>
        )}
      </main>
    </>
  );
}
