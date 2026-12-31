import Link from "next/link";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
export default function NotFound() {
  return (
    <>
      <header className="site-bar">
        <div className="frame topbar">
          <Link href="/" aria-label="LendLoop home">
            <Logo />
          </Link>
        </div>
      </header>
      <main id="main" className="frame workspace">
        <h1>Page not found</h1>
        <p>This page isn’t part of the neighborhood board.</p>
        <Button asChild className="action yellow">
          <Link href="/browse">Browse tools</Link>
        </Button>
      </main>
    </>
  );
}
