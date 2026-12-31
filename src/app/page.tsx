import { Suspense } from "react";
import { LendLoopApp } from "@/features/lendloop-app";
export default function Page() {
  return (
    <Suspense fallback={<p role="status">Loading LendLoop…</p>}>
      <LendLoopApp />
    </Suspense>
  );
}
