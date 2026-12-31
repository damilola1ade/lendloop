// Plain text only: no HTML, attachments, remote content or caller-selected recipients.
export function emailMessage(
  kind: string,
  loan: { title: string; start: string; end: string },
  appUrl: string,
) {
  const messages: Record<string, [string, string]> = {
    "request.created": [
      "New borrow request",
      "A neighbor has requested your tool.",
    ],
    "request.approved": [
      "Borrow request approved",
      "Your borrow request has been approved.",
    ],
    "request.declined": [
      "Borrow request declined",
      "Your borrow request has been declined.",
    ],
    "request.cancelled": [
      "Borrow request cancelled",
      "The borrower has cancelled their request.",
    ],
    "request.expired": [
      "Borrow request expired",
      "Your request expired before it was approved.",
    ],
    "loan.returned": [
      "Tool return confirmed",
      "The lender has confirmed your tool return.",
    ],
    overdue: [
      "Tool return reminder",
      "Your borrowed tool is overdue. Please arrange its return with the lender.",
    ],
  };
  const message = messages[kind];
  if (!message) throw new Error("INVALID_EMAIL_KIND");
  const url = new URL(appUrl);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.hostname === "localhost"))
  )
    throw new Error("INVALID_APP_URL");
  url.pathname =
    kind === "request.created" || kind === "request.cancelled"
      ? "/incoming"
      : "/requests";
  return {
    subject: `LendLoop: ${message[0]}`,
    text: `${message[1]}\n\nTool: ${loan.title}\nDates: ${loan.start} to ${loan.end} (inclusive)\n\nView details: ${url.href}\n\nLendLoop — Borrow a tool. Lend a hand.`,
  };
}

// Convex's authenticated tokenIdentifier is issuer|subject. Fail closed if it
// doesn't belong to the configured Clerk issuer; never use an alias as email.
export function clerkSubject(identity: string, issuer: string) {
  const prefix = `${issuer}|`;
  const subject = identity.startsWith(prefix)
    ? identity.slice(prefix.length)
    : "";
  if (!/^user_[a-zA-Z0-9]+$/.test(subject))
    throw new Error("INVALID_EMAIL_IDENTITY");
  return subject;
}

export function verifiedEmail(user: {
  primary_email_address_id?: string | null;
  email_addresses?: {
    id: string;
    email_address: string;
    verification?: { status: string } | null;
  }[];
}) {
  const email = user.email_addresses?.find(
    (e) =>
      e.id === user.primary_email_address_id &&
      e.verification?.status === "verified",
  )?.email_address;
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s<>(),;:\\"\r\n]+@[^\s<>(),;:\\"\r\n]+\.[^\s<>(),;:\\"\r\n]+$/.test(
      email,
    )
  )
    throw new Error("NO_VERIFIED_EMAIL");
  return email;
}
