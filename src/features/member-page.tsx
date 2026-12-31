import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { LendLoopApp } from "./lendloop-app";

export default async function MemberPage() {
  await auth.protect();
  return (
    <Suspense fallback={<p role="status">Loading LendLoop…</p>}>
      <LendLoopApp />
    </Suspense>
  );
}
