"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { Bell } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { instant } from "@/lib/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unread = useQuery(api.notifications.unread);
  const { results, status, loadMore } = usePaginatedQuery(
    api.notifications.list,
    open ? {} : "skip",
    { initialNumItems: 10 },
  );
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const count =
    unread === undefined ? "" : unread > 99 ? "99+" : String(unread);

  async function readNotice(notice?: { id: Id<"deliveries">; href: string }) {
    setBusy(true);
    setError("");
    try {
      if (notice) {
        await markRead({ id: notice.id });
        setOpen(false);
        router.push(notice.href);
      } else await markAllRead({});
    } catch {
      setError("Couldn’t update notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          className="notification-bell"
          aria-label={
            unread ? `Notifications, ${count} unread` : "Notifications"
          }
        >
          <Bell size={21} aria-hidden />
          {!!unread && (
            <span className="notification-count" aria-hidden>
              {count}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={12}
        collisionPadding={12}
        className="notification-menu"
        aria-label="Notifications"
      >
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuItem
          disabled={!unread || busy}
          onSelect={(event) => {
            event.preventDefault();
            void readNotice();
          }}
        >
          Mark all read
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {error && (
          <p role="alert" className="notification-message">
            {error}
          </p>
        )}
        {status === "LoadingFirstPage" ? (
          <p role="status" className="notification-message">
            Loading notifications…
          </p>
        ) : results.length === 0 ? (
          <p className="notification-message">
            You’re all caught up. New updates will appear here.
          </p>
        ) : (
          results.map((notice) => (
            <DropdownMenuItem
              key={notice.id}
              disabled={busy}
              className="notification-item"
              data-unread={!notice.read}
              onSelect={(event) => {
                event.preventDefault();
                void readNotice(notice);
              }}
            >
              <span className="notification-title">
                {!notice.read && (
                  <span className="notification-dot" aria-label="Unread" />
                )}
                {notice.title}
              </span>
              <span className="notification-tool">{notice.tool}</span>
              <time dateTime={new Date(notice.at).toISOString()}>
                {instant(notice.at)}
              </time>
            </DropdownMenuItem>
          ))
        )}
        {(status === "CanLoadMore" || status === "LoadingMore") && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={status === "LoadingMore"}
              onSelect={(event) => {
                event.preventDefault();
                loadMore(10);
              }}
            >
              {status === "LoadingMore"
                ? "Loading…"
                : "Load older notifications"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
