"use client";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
} from "@/components/ui/alert-dialog";
import { useClock } from "@/lib/clock";
import { ConvexError } from "convex/values";
import { useRef, useState, useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  Check,
  Trash2,
  ShieldCheck,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import {
  categories,
  conditions,
  listingSchema,
  days,
  addDays,
  overlaps,
  type Listing,
} from "../../shared/domain";
import type { Detail, Tool, Loan } from "@/lib/types";
import { period, instant, date, activitySummary } from "@/lib/types";
import { Art, Person, Status } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
export function Modal({
  children,
  close,
  wide = false,
}: {
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className={"overlay " + (wide ? "wide-modal" : "")}>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function Intro({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <>
      <DialogTitle className="dialog-title">{title}</DialogTitle>
      <DialogDescription className="dialog-sub">
        {description}
      </DialogDescription>
    </>
  );
}
export function ListingForm({
  tool,
  close,
  save,
}: {
  tool?: Omit<Tool, "pending">;
  close: () => void;
  save: (data: Listing, key: string) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Listing>({
    resolver: zodResolver(listingSchema),
    defaultValues: tool
      ? {
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
        }
      : { name: "", description: "" },
  });
  const [error, setError] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const values = useWatch({ control });
  const desc = values.description ?? "";
  useEffect(() => {
    if (!isDirty) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [isDirty]);
  const cancel = () => {
    if (!isDirty || window.confirm("Discard unsaved changes?")) close();
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) cancel();
      }}
    >
      <DialogContent className="overlay">
        <form
          className="pad listing-form"
          noValidate
          onSubmit={handleSubmit(async (data) => {
            setError("");
            try {
              await save(data, key);
            } catch {
              setError(
                "Couldn’t save. Check your connection or reload if this listing changed. Your input is preserved.",
              );
            }
          })}
        >
          <Intro
            title={tool ? "Edit listing" : "List a tool"}
            description={
              tool
                ? "Keep the details up to date for your neighbors."
                : "What would you like to share with your neighbors?"
            }
          />
          <div className="form-field">
            <label htmlFor="tool-name">Tool name</label>
            <Input
              id="tool-name"
              placeholder="e.g. Cordless drill"
              maxLength={80}
              {...register("name")}
              aria-invalid={!!errors.name}
              aria-describedby="name-error"
            />
            <small id="name-error" className="danger-text">
              {errors.name?.message}
            </small>
          </div>
          <div className="split-form">
            {(["category", "condition"] as const).map((field) => (
              <div className="form-field" key={field}>
                <label htmlFor={field}>
                  {field === "category" ? "Category" : "Condition"}
                </label>
                <Select
                  value={values[field] ?? ""}
                  onValueChange={(v) =>
                    setValue(field, v as Listing[typeof field], {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger
                    id={field}
                    className="select-field"
                    aria-invalid={!!errors[field]}
                    aria-describedby={field + "-error"}
                  >
                    <SelectValue placeholder="Choose…" />
                  </SelectTrigger>
                  <SelectContent position="popper" sideOffset={5}>
                    {(field === "category" ? categories : conditions).map(
                      (opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
                <small className="danger-text" id={field + "-error"}>
                  {errors[field]?.message}
                </small>
              </div>
            ))}
          </div>
          <div className="form-field">
            <label htmlFor="desc">
              Description <span>{desc.length}/400</span>
            </label>
            <Textarea
              id="desc"
              placeholder="What’s included? Any quirks or care instructions?"
              maxLength={400}
              {...register("description")}
              aria-invalid={!!errors.description}
              aria-describedby="desc-error privacy"
            />
            <small className="danger-text" id="desc-error">
              {errors.description?.message}
            </small>
            <small id="privacy">
              Keep contact details and addresses out of your listing.
            </small>
          </div>
          {error && (
            <p role="alert" className="danger-text">
              {error}
            </p>
          )}
          <div className="foot-actions">
            <Button type="button" className="action line" onClick={cancel}>
              Cancel
            </Button>
            <Button disabled={isSubmitting} className="action yellow">
              {isSubmitting
                ? "Saving…"
                : tool
                  ? "Save changes"
                  : "Publish listing"}{" "}
              <ArrowRight />
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
const civil = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const local = (s: string) => new Date(s + "T12:00:00");
export function ToolDetail({
  tool,
  close,
  borrow,
  edit,
}: {
  tool: Detail;
  close: () => void;
  borrow: (a: string, b: string, key: string) => Promise<void>;
  edit: () => void;
}) {
  const [range, setRange] = useState<DateRange>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const command = useRef(crypto.randomUUID());
  const start = range?.from ? civil(range.from) : null,
    end = range?.to ? civil(range.to) : null;
  const ready = !!(
    start &&
    end &&
    days(start, end) <= 14 &&
    days(start, end) > 0 &&
    !tool.blocked.some((b) => overlaps(start, end, b.start, b.end))
  );
  return (
    <Modal wide close={close}>
      <div className="detail-view">
        <section className="tool-info">
          <Art tool={tool} className="large-print">
            <Status value={tool.status} />
          </Art>
          <div className="tool-text">
            <DialogTitle className="dialog-title">{tool.name}</DialogTitle>
            <p className="meta">
              {tool.category} · {tool.condition}
            </p>
            <DialogDescription className="dialog-sub">
              {tool.description}
            </DialogDescription>
            <Person {...tool.owner} full />
          </div>
        </section>
        {tool.own || tool.pending || tool.status === "Overdue" ? (
          <section className="simple-detail">
            <h3>
              {tool.own
                ? "Your listing"
                : tool.pending
                  ? "Request pending"
                  : "Return pending"}
            </h3>
            <p>
              {tool.own
                ? "Manage your listing and incoming requests."
                : tool.pending
                  ? "The lender hasn’t made a decision yet. Check My requests."
                  : "This tool is overdue. New requests reopen after return."}
            </p>
            <Button className="action yellow" onClick={tool.own ? edit : close}>
              {tool.own ? "Edit listing" : "Back to tools"}
            </Button>
          </section>
        ) : (
          <section className="borrow">
            <h3>Request to borrow</h3>
            <p>
              Choose up to 14 days, including the return date.
              {tool.zone !== "UTC" && " Board time: " + tool.zone}
            </p>
            <Calendar
              mode="range"
              today={local(tool.day)}
              defaultMonth={local(tool.day)}
              startMonth={local(tool.day)}
              endMonth={local(addDays(tool.day, 90))}
              selected={range}
              onSelect={(r) => {
                setRange(r);
                command.current = crypto.randomUUID();
              }}
              showOutsideDays={false}
              excludeDisabled
              disabled={[
                { before: local(tool.day) },
                { after: local(addDays(tool.day, 90)) },
                ...tool.blocked.map((b) => ({
                  from: local(b.start),
                  to: local(b.end),
                })),
              ]}
            />
            <div className="selection">
              <CalendarDays size={18} />
              {start
                ? end
                  ? period(start, end) + " · " + days(start, end) + " days"
                  : period(start, start) + " – Choose return date"
                : "Select a start date"}
              {start && (
                <button onClick={() => setRange(undefined)}>Clear</button>
              )}
            </div>
            {start && end && !ready && (
              <p role="alert" className="danger-text">
                Choose a free range of 1–14 days.
              </p>
            )}
            {error && (
              <p role="alert" className="danger-text">
                {error}
              </p>
            )}
            <Button
              className="action yellow wide"
              disabled={!ready || busy}
              onClick={async () => {
                if (!start || !end) return;
                setBusy(true);
                try {
                  await borrow(start, end, command.current);
                } catch {
                  setError(
                    "Request failed. These dates may have changed. Choose free dates or retry with your selection.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Sending…" : "Send request"} <ArrowRight />
            </Button>
          </section>
        )}
      </div>
    </Modal>
  );
}
export function Confirmation({
  title,
  description,
  action,
  close,
  danger = false,
  run,
}: {
  title: string;
  description: string;
  action: string;
  close: () => void;
  danger?: boolean;
  run: (key: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  return (
    <AlertDialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <AlertDialogContent>
        <section className="pad confirm">
          <div className={"step-icon " + (danger ? "red" : "")}>
            {danger ? (
              <Trash2 />
            ) : title.includes("Trusted") ? (
              <ShieldCheck />
            ) : (
              <Check />
            )}
          </div>
          <AlertDialogTitle className="dialog-title">{title}</AlertDialogTitle>
          <AlertDialogDescription className="dialog-sub">
            {description}
          </AlertDialogDescription>
          {error && (
            <p role="alert" className="danger-text">
              {error}
            </p>
          )}
          <div className="foot-actions">
            <Button className="action line" onClick={close}>
              Go back
            </Button>
            <Button
              className={"action " + (danger ? "danger" : "yellow")}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await run(key.current);
                  close();
                } catch (error) {
                  setError(
                    error instanceof ConvexError &&
                      error.data !== null &&
                      typeof error.data === "object" &&
                      "code" in error.data &&
                      error.data.code === "LAST_ADMIN"
                      ? "You can’t remove the last admin. Make another user an admin first."
                      : "This action couldn’t complete. Check your connection and refresh if the record changed.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Working…" : action}
            </Button>
          </div>
        </section>
      </AlertDialogContent>
    </AlertDialog>
  );
}
export function LoanDetail({
  loan,
  close,
  children,
  scope = "requests",
  now: fixedNow,
  day,
}: {
  scope?: string;
  now?: number;
  day?: string;
  loan: Loan;
  close: () => void;
  children: React.ReactNode;
}) {
  const realNow = useClock(),
    now = fixedNow ?? realNow,
    today = day ?? new Date(now).toISOString().slice(0, 10);
  return (
    <Modal close={close}>
      <section className="pad timeline">
        <Intro
          title="Request details"
          description={
            loan.status === "pending"
              ? "Awaiting the lender’s decision"
              : loan.status === "approved"
                ? loan.end < today
                  ? "Return overdue"
                  : loan.start > today
                    ? "Upcoming loan"
                    : "On loan"
                : loan.status[0].toUpperCase() + loan.status.slice(1)
          }
        />
        <div className="recap">
          <Art
            tool={{ name: loan.title, category: loan.category }}
            className="thumb"
          />
          <div>
            <strong>{loan.title}</strong>
            <p>
              {period(loan.start, loan.end)}, {loan.start.slice(0, 4)}
            </p>
          </div>
          <Status value={loan.status[0].toUpperCase() + loan.status.slice(1)} />
        </div>
        <div className="parties">
          <div>
            Lender
            <Person {...loan.lender} />
          </div>
          <div>
            Borrower
            <Person {...loan.borrower} />
          </div>
        </div>
        <h3>Activity</h3>
        <ol>
          {loan.activity.map((a, i) => (
            <li key={i}>
              <span>
                <Clock3 />
              </span>
              <div>
                <b>
                  {
                    activitySummary(
                      { ...loan, activity: [a] },
                      scope,
                      now,
                    ).split(" · ")[0]
                  }
                </b>
                <p>
                  {
                    activitySummary(
                      { ...loan, activity: [a] },
                      scope,
                      now,
                    ).split(" · ")[1]
                  }
                  {a.reason && " · " + a.reason}
                </p>
              </div>
            </li>
          ))}
          <li>
            <span>
              <CalendarDays />
            </span>
            <div>
              <b>Request submitted</b>
              <p>
                {date(new Date(loan.submittedAt).toISOString().slice(0, 10))}
              </p>
            </div>
          </li>
        </ol>
        {!!loan.notifications.length && <h3>Your notifications</h3>}
        {loan.notifications.length
          ? loan.notifications.map((n, i) => (
              <p key={i}>
                {n.kind} · {instant(n.sentAt)}
              </p>
            ))
          : null}
        <div className="foot-actions">{children}</div>
      </section>
    </Modal>
  );
}
