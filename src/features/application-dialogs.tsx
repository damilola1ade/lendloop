"use client";
import type { Dispatch, SetStateAction } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Tool, Loan, Lender, Page, Member } from "@/lib/types";
import { period } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { toolId as asToolId, loanId, userId } from "./use-application-data";
import type { useApplicationData } from "./use-application-data";
import { LoanActions, type Decision } from "./workspace";
import {
  Modal,
  Intro,
  ListingForm,
  ToolDetail,
  Confirmation,
  LoanDetail,
} from "./dialogs";

export type Prompt =
  | { kind: "remove"; tool: Tool }
  | { kind: "trust"; lender: Lender }
  | { kind: "decision"; loan: Loan; action: Decision }
  | { kind: "loan"; id: string };

export function ApplicationDialogs({
  account,
  page,
  creating,
  toolId,
  linkedLoan,
  data,
  prompt,
  setPrompt,
  decide,
  saved,
}: {
  account?: Member;
  page: Page;
  creating: boolean;
  toolId?: string;
  linkedLoan: string | null;
  data: ReturnType<typeof useApplicationData>;
  prompt: Prompt | null;
  setPrompt: Dispatch<SetStateAction<Prompt | null>>;
  decide: (loan: Loan, action: Decision) => void;
  saved: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { detail, loans, day } = data;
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
  return (
    <>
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
                      ? (account?.alias ?? "You")
                      : prompt.lender.alias) +
                    " will no longer have a badge on their listings."
                  : "A Trusted Lender badge will appear beside " +
                    (prompt.lender.id === account?.id
                      ? (account?.alias ?? "You")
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
            saved();
          }}
        />
      )}
    </>
  );
}
