import type { Listing, Status as LoanStatus } from "../../shared/domain";
export type Person = {
  id: string;
  alias: string;
  avatar: number;
  imageUrl?: string;
  trusted: boolean;
};
export type Member = Person & {
  role: "user" | "admin";
};
export type Tool = Listing & {
  id: string;
  revision: number;
  owner: Person;
  own: boolean;
  status: string;
  pending?: number;
  removed?: boolean;
};
export type Detail = Omit<Tool, "pending"> & {
  day: string;
  zone: string;
  blocked: { start: string; end: string }[];
  pending: boolean;
};
export type Loan = {
  id: string;
  toolId: string;
  title: string;
  category: Listing["category"];
  start: string;
  end: string;
  status: LoanStatus;
  revision: number;
  reason: string | null;
  lender: Person;
  borrower: Person;
  submittedAt: number;
  activity: {
    kind: string;
    state: string;
    at: number;
    reason: string | null;
  }[];
  notifications: { kind: string; sentAt: number }[];
  handoffWarning: boolean;
};
export type Lender = Person & { listings: number };
export type Page =
  "home" | "browse" | "listings" | "requests" | "incoming" | "admin";
export const date = (s: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(s + "T12:00Z"));
export const period = (a: string, b: string) =>
  a === b ? date(a) : date(a) + " – " + date(b);
export const instant = (n: number) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(n) + " UTC";

export function activitySummary(loan: Loan, scope: string, now = Date.now()) {
  const activity = loan.activity[0];
  if (!activity) return "No activity yet";
  const delivered = activity.state === "Delivered";
  const label =
    activity.state === "Preview only"
      ? "Preview update"
      : activity.kind === "overdue"
        ? "Overdue reminder sent"
        : activity.kind === "loan.returned"
          ? "Return confirmed"
          : activity.kind === "request.created" && delivered
            ? scope === "requests"
              ? "Lender notified"
              : "Request notification delivered"
            : activity.kind === "request.approved" && delivered
              ? "Approval delivered"
              : activity.kind === "request.declined" && delivered
                ? "Decision delivered"
                : activity.kind === "request.cancelled" && delivered
                  ? "Lender notified"
                  : ({
                      "request.created": "Request notification",
                      "request.approved": "Approval notification",
                      "request.declined": "Decision notification",
                      "request.cancelled": "Cancellation notification",
                      "request.expired": "Expiry notification",
                    }[activity.kind] ?? "Notification") +
                    " " +
                    activity.state.toLowerCase();
  const elapsed = Math.max(0, now - activity.at),
    minutes = Math.floor(elapsed / 60000),
    hours = Math.floor(elapsed / 3600000);
  const day = new Date(activity.at).toISOString().slice(0, 10),
    today = new Date(now).toISOString().slice(0, 10);
  const time =
    activity.kind === "overdue" && day === today
      ? "Today at " +
        new Intl.DateTimeFormat("en-US", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "UTC",
        }).format(activity.at)
      : minutes < 60
        ? Math.max(1, minutes) + " min ago"
        : hours < 24
          ? hours + " hr ago"
          : date(day);
  return label + " · " + time;
}
