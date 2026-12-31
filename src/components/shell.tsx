"use client";
import Link from "next/link";
import {
  ArrowUpRight,
  Boxes,
  ChevronDown,
  ClipboardList,
  Inbox,
  LayoutGrid,
  LogOut,
  Plus,
  Shield,
  Search,
  Handshake,
  PackageCheck,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Logo, Face } from "./brand";
import { NotificationBell } from "./notification-bell";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import type { Member, Page } from "@/lib/types";
const subscribeOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};
const subscribeHydration = () => () => {};
export function Shell({
  page,
  member,
  pending = 0,
  signIn,
  signOut,
  manageAccount,
  children,
}: {
  page: Page;
  member?: Member;
  pending?: number;
  signIn: () => void;
  signOut?: () => void;
  manageAccount?: () => void;
  children: React.ReactNode;
}) {
  const [help, setHelp] = useState(false);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  return (
    <div
      data-hydrated={hydrated}
      className={member ? "member-app" : "guest-app"}
    >
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-bar">
        <div className="frame topbar">
          <Link href={member ? "/browse" : "/"} aria-label="LendLoop home">
            <Logo />
          </Link>
          {member && (
            <nav className="main-nav" aria-label="Main">
              {(
                [
                  ["browse", "Browse tools", "Browse", LayoutGrid],
                  ["listings", "My listings", "Listings", Boxes],
                  ["requests", "My requests", "Requests", ClipboardList],
                  ["incoming", "Incoming requests", "Incoming", Inbox],
                ] as const
              ).map(([id, long, short, Icon]) => (
                <Link
                  key={id}
                  href={"/" + id}
                  aria-current={page === id ? "page" : undefined}
                >
                  <Icon aria-hidden />
                  <span className="long">{long}</span>
                  <span className="short">{short}</span>
                  {id === "incoming" && pending > 0 && <b>{pending}</b>}
                </Link>
              ))}
            </nav>
          )}
          <div className="actions">
            {!member ? (
              <>
                <button className="how" onClick={() => setHelp(true)}>
                  How it works
                </button>
                <Button className="action dark" onClick={signIn}>
                  Sign in <ArrowUpRight />
                </Button>
              </>
            ) : (
              <>
                <Button asChild className="action yellow add">
                  <Link
                    href={"/listings/new?from=" + page}
                    aria-label="List a tool"
                  >
                    <Plus />
                    <span className="add-label">List a tool</span>
                  </Link>
                </Button>
                <NotificationBell />
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button className="avatar-btn" aria-label="Account menu">
                      <Face id={member.avatar} imageUrl={member.imageUrl} />
                      <ChevronDown size={15} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="profile-menu"
                    sideOffset={12}
                  >
                    <DropdownMenuLabel>
                      <b>{member.alias}</b>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {manageAccount && (
                      <DropdownMenuItem onSelect={manageAccount}>
                        Manage account
                      </DropdownMenuItem>
                    )}
                    {member.role === "admin" && (
                      <DropdownMenuItem asChild>
                        <Link href="/admin">
                          <Shield />
                          Administration
                        </Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => setHelp(true)}>
                      How it works
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={signOut}>
                      <LogOut />
                      Sign out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        </div>
      </header>
      {!online && (
        <p className="notice" role="status">
          You’re offline. Reconnect to save changes.
        </p>
      )}
      {children}
      <footer className="frame base">
        <Logo />
        <button onClick={() => setHelp(true)}>
          How it works <ArrowUpRight size={15} />
        </button>
      </footer>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="overlay">
          <section className="pad how-box">
            <DialogTitle className="dialog-title">How it works</DialogTitle>
            <DialogDescription className="dialog-sub">
              Lend and borrow tools for free in your neighborhood.
            </DialogDescription>
            {(
              [
                [
                  Search,
                  "Find a tool",
                  "Browse by category and pick the dates you need.",
                ],
                [
                  Handshake,
                  "Agree on the loan",
                  "The lender approves or declines. Arrange pickup with your neighbor directly.",
                ],
                [
                  PackageCheck,
                  "Return it on time",
                  "The lender confirms the return. Overdue loans get a daily reminder.",
                ],
              ] as const
            ).map(([Icon, title, body]) => (
              <div className="how-row" key={title}>
                <span className="step-icon">
                  <Icon />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </div>
            ))}
            <Button
              className="action yellow wide"
              onClick={() => setHelp(false)}
            >
              Got it
            </Button>
          </section>
        </DialogContent>
      </Dialog>
    </div>
  );
}
