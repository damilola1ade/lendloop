"use client";
import { usePathname } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { MemberSession } from "./member-session";
import { ApplicationContent } from "./application-content";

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
