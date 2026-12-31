"use client";
import { useState } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Member } from "@/lib/types";
import { Person } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Confirmation } from "./dialogs";

export function AdminUsers() {
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.users,
    {},
    { initialNumItems: 24 },
  );
  const setRole = useMutation(api.admin.setRole);
  const [change, setChange] = useState<{
    user: Member;
    role: Member["role"];
  } | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <section className="admin-users" aria-label="User roles">
      <p className="role-help">
        Admins can view all loans, remove listings and manage users. At least
        one admin must remain.
      </p>
      <p role="status" className={saved ? "notice" : "sr-only"}>
        {saved ? "Role updated." : ""}
      </p>
      {status === "LoadingFirstPage" ? (
        <p role="status">Loading users…</p>
      ) : results.length === 0 ? (
        <p>No users yet.</p>
      ) : (
        <ul className="lenders">
          {results.map((user) => (
            <li key={user.id}>
              <Person {...user} full />
              <Select
                value={user.role}
                onValueChange={(value) => {
                  if (
                    (value === "user" || value === "admin") &&
                    value !== user.role
                  ) {
                    setSaved(false);
                    setChange({ user, role: value });
                  }
                }}
              >
                <SelectTrigger aria-label={`Role for ${user.alias}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">User</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
      )}
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button
          className="action line load-more"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(24)}
        >
          {status === "LoadingMore" ? "Loading…" : "Load more users"}
        </Button>
      )}
      {change && (
        <Confirmation
          title="Change user role?"
          description={`Set ${change.user.alias} to ${change.role === "admin" ? "Admin" : "User"}? ${change.role === "admin" ? "This grants access to administration and role management." : "This removes their administrator access."}`}
          action="Save role"
          close={() => setChange(null)}
          run={async (commandId) => {
            await setRole({
              id: change.user.id as Id<"users">,
              role: change.role,
              expected: change.user.role,
              commandId,
            });
            setSaved(true);
          }}
        />
      )}
    </section>
  );
}
