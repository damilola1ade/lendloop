import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { FrontendApplication } from "./frontend-application";

export default async function MemberPage() {
  await auth.protect();
  return (
    <Suspense fallback={<p role="status">Loading LendLoop…</p>}>
      <FrontendApplication />
    </Suspense>
  );
}
