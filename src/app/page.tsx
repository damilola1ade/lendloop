import { Suspense } from "react";
import { FrontendApplication } from "@/features/frontend-application";
export default function Page() {
  return (
    <Suspense fallback={<p role="status">Loading LendLoop…</p>}>
      <FrontendApplication />
    </Suspense>
  );
}
