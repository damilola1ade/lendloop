import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand";

export default function AuthPage() {
  return (
    <main className="auth-page">
      <Link href="/" aria-label="LendLoop home">
        <Logo />
      </Link>
      <Suspense fallback={<p role="status">Loading secure sign-in…</p>}>
        <SignIn />
      </Suspense>
      <p className="auth-note">Share tools with your neighborhood.</p>
    </main>
  );
}
