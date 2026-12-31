"use client";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <>
      <header className="site-bar">
        <div className="frame topbar">
          <Logo />
        </div>
      </header>
      <main id="main" className="frame workspace">
        <h1>This page couldn’t load</h1>
        <p role="alert">
          Check your connection and sign in again if your session expired.
        </p>
        <Button className="action yellow" onClick={reset}>
          Try again
        </Button>
      </main>
    </>
  );
}
