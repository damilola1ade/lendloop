"use client";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Page } from "@/lib/types";
import type { Filters } from "./catalog";

export function useApplicationData(
  page: Page,
  tab: string,
  filters: Filters,
  canAdmin: boolean,
  toolId?: string,
  selectedLoanId?: string,
) {
  const options = { initialNumItems: 24 };
  const search = { search: filters.search, category: filters.category };
  const publicTools = usePaginatedQuery(
    api.tools.publicList,
    page === "home" ? search : "skip",
    options,
  );
  const catalog = usePaginatedQuery(
    api.tools.list,
    page === "browse" ? { ...search, available: filters.available } : "skip",
    options,
  );
  const mine = usePaginatedQuery(
    api.tools.mine,
    page === "listings" ? {} : "skip",
    options,
  );
  const adminTools = usePaginatedQuery(
    api.tools.adminList,
    canAdmin && page === "admin" && tab === "Listings" ? {} : "skip",
    options,
  );
  const lenders = usePaginatedQuery(
    api.admin.lenders,
    canAdmin && page === "admin" && tab === "Lenders" ? {} : "skip",
    options,
  );
  const loans = usePaginatedQuery(
    api.loans.list,
    page === "requests" ||
      page === "incoming" ||
      (canAdmin && page === "admin" && tab === "All loans")
      ? { scope: page }
      : "skip",
    options,
  );
  const board = useQuery(api.viewer.board);
  const detail = useQuery(api.tools.lookup, toolId ? { slug: toolId } : "skip");
  const selectedLoan = useQuery(
    api.loans.byId,
    selectedLoanId ? { id: selectedLoanId } : "skip",
  );
  const pending = useQuery(
    api.loans.pendingCount,
    page !== "home" ? {} : "skip",
  );

  const save = useMutation(api.tools.save);
  const remove = useMutation(api.tools.remove);
  const request = useMutation(api.loans.request);
  const decide = useMutation(api.loans.decide);
  const trust = useMutation(api.admin.setTrusted);
  const current =
    page === "home"
      ? publicTools
      : page === "browse"
        ? catalog
        : page === "listings"
          ? mine
          : canAdmin && page === "admin" && tab === "Listings"
            ? adminTools
            : canAdmin && page === "admin" && tab === "Lenders"
              ? lenders
              : loans;
  return {
    tools:
      page === "home"
        ? publicTools.results
        : page === "browse"
          ? catalog.results
          : page === "admin"
            ? adminTools.results
            : mine.results,
    loans: loans.results,
    lenders: lenders.results,
    detail,
    selectedLoan,
    day: board?.day ?? "",
    pending: pending ?? 0,
    loading: !board || current.status === "LoadingFirstPage",
    detailLoading: !!toolId && detail === undefined,
    more:
      current.status === "CanLoadMore" ? () => current.loadMore(24) : undefined,
    save,
    remove,
    request,
    decide,
    trust,
  };
}

// IDs originate in validated server projections. URL slugs use tools.lookup instead.
export const toolId = (id: string) => id as Id<"tools">;
export const loanId = (id: string) => id as Id<"loans">;
export const userId = (id: string) => id as Id<"users">;
