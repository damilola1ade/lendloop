"use client";
import { useEffect, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useUser } from "@clerk/nextjs";
import { api } from "../../convex/_generated/api";
import { profileName } from "../../shared/profile";
import type { Member } from "@/lib/types";
import { Button } from "@/components/ui/button";

export function MemberSession({
  children,
}: {
  children: (account: Member) => React.ReactNode;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { user } = useUser();
  const profile = useQuery(api.viewer.me, isAuthenticated ? {} : "skip");
  const ensure = useMutation(api.viewer.ensure);
  const [error, setError] = useState(false);
  const imageUrl = user?.hasImage ? user.imageUrl : null;
  const alias = profileName(
    user?.fullName,
    user?.primaryEmailAddress?.emailAddress,
    user?.username,
  );
  useEffect(() => {
    if (
      isAuthenticated &&
      user &&
      profile !== undefined &&
      (profile === null ||
        (profile.imageUrl ?? null) !== imageUrl ||
        profile.alias !== alias)
    ) {
      void ensure({ imageUrl, alias }).catch(() => setError(true));
    }
  }, [isAuthenticated, user, profile, imageUrl, alias, ensure]);
  if (error || (!isLoading && !isAuthenticated)) {
    return (
      <main className="frame workspace">
        <h1>Your account couldn’t connect</h1>
        <p>
          Check that the Convex integration is enabled in Clerk and its issuer
          domain is configured on the Convex deployment, then try again.
        </p>
        <Button
          className="action dark"
          onClick={() => window.location.reload()}
        >
          Try again
        </Button>
      </main>
    );
  }
  if (!profile)
    return (
      <main className="frame workspace">
        <p role="status">Connecting your account…</p>
      </main>
    );
  return children({
    ...profile,
    imageUrl: user?.hasImage ? user.imageUrl : undefined,
  });
}
