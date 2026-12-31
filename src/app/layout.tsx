import { ConvexClientProvider } from "@/components/convex-provider";
import { ClerkProvider } from "@clerk/nextjs";
import { headers } from "next/headers";
import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "LendLoop · Borrow a tool. Lend a hand.",
  description: "Share tools with your neighborhood.",
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await headers();
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/fonts/dm-sans.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <ClerkProvider
          dynamic
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/browse"
          signUpFallbackRedirectUrl="/browse"
          afterSignOutUrl="/"
          appearance={{
            variables: {
              colorPrimary: "#1e201c",
              colorBackground: "#ffffff",
              colorForeground: "#1e201c",
              fontFamily: '"DM Sans", Arial, sans-serif',
              borderRadius: "12px",
            },
          }}
        >
          <ConvexClientProvider>{children}</ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
