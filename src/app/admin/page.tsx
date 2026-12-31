import { auth } from "@clerk/nextjs/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "../../../convex/_generated/api";
import Link from "next/link";
import MemberPage from "@/features/member-page";

export default async function AdminPage() {
  await auth.protect();
  const { getToken, sessionClaims } = await auth();
  const token = await getToken(
    sessionClaims?.aud === "convex" ? {} : { template: "convex" },
  );
  if (!token)
    throw new Error("Your Clerk session could not connect to Convex.");
  const user = await fetchQuery(api.viewer.me, {}, { token });
  if (user?.role !== "admin") {
    return (
      <main id="main" className="frame workspace">
        <h1>Access restricted</h1>
        <p>You need an administrator account to open this page.</p>
        <Link href="/browse" className="action dark">
          Browse tools
        </Link>
      </main>
    );
  }
  return <MemberPage />;
}
