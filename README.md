# LendLoop

A neighborhood tool-sharing app built with Next.js, React, TypeScript, Convex, Clerk, and n8n. Borrow tools, manage listings, and receive automated notifications.

## Screenshots

### Home

![Home](assets/screenshots/home.png)

### Sign In

![Sign In](assets/screenshots/sign-in.png)

### Browse Tools

![Browse Tools](assets/screenshots/browse-tools.png)

### My Listings

![My Listings](assets/screenshots/my-listings.png)

### My Requests

![My Requests](assets/screenshots/my-requests.png)

### Incoming Requests

![Incoming Requests](assets/screenshots/incoming-requests.png)

### List a Tool

![List a Tool](assets/screenshots/list-a-tool.png)

### Administration

![Administration](assets/screenshots/administration.png)

### Notification Bell

![Notification Bell](assets/screenshots/notification-bell.png)

### Email Notifications

![Email Notifications](assets/screenshots/email-notifications.png)

### Convex Database

![Convex Database](assets/screenshots/convex-database.png)

### n8n Automation Workflows

![n8n Automation Workflows](assets/screenshots/n8n-workflows.png)

## Local setup

You need Node.js 22.12+, npm, Docker Desktop, and Clerk and Convex accounts. Next.js and n8n run locally; Clerk and Convex are hosted services.

### 1. Configure authentication and the backend

Copy [`.env.example`](.env.example) to `.env.local`:

```sh
cp .env.example .env.local
```

Create a Clerk application and enable its **Convex integration**. Replace the Clerk placeholders in `.env.local`:

```dotenv
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=your_publishable_key
CLERK_SECRET_KEY=your_secret_key
```

Create a Convex project. In its **development deployment's environment settings**, add:

```dotenv
CLERK_JWT_ISSUER_DOMAIN=https://your-clerk-frontend-api-domain
BOARD_TIMEZONE=UTC
AUTOMATION_ENABLED=false
EMAIL_ENABLED=false
```

### 2. Install and initialize

```sh
nvm use
npm install
```

Installation runs `convex dev --once`, prompts for Convex sign-in/project selection if needed, preserves or generates local automation secrets, and builds the signing adapter. The Convex CLI adds `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`. CI, production builds, and environments with a Convex deploy key skip this local setup.

To rerun initialization later:

```sh
npm run postinstall
```

### 3. Start the app

Start Docker Desktop, then run:

```sh
npm run dev
```

This starts n8n and its Docker services, connects the HTTPS tunnel to the development Convex deployment, then runs Convex and Next.js together. Startup stops if the automation connection fails. Complete the first-time n8n setup below before using this combined command. Ctrl+C stops both development servers. Docker stays running; use `npm run automation:down` to stop its containers. To run either server separately, use `npm run dev:frontend` or `npm run dev:convex`.

Open **http://localhost:3000**. Sign in and create a listing. Use a second account to test borrowing.

## n8n setup

Start Docker Desktop, then run:

```sh
npm run automation:up
```

This uses [automation/compose.yaml](automation/compose.yaml) to start n8n, PostgreSQL, and the signing adapters. Generated automation secrets are added to the same root `.env.local` file used by Next.js and the Convex CLI. Keep this file private and Git-ignored. Hosted Convex environment settings are still configured separately in its dashboard.

Open **http://localhost:5678** and create the n8n owner account. For the first setup, run:

```sh
npm run automation:import
npm run automation:publish
npm run automation:connect
```

The connection command configures signing keys and the temporary HTTPS callback on your development Convex deployment, then enables automation.

After the first setup, `npm run dev` starts and reconnects automation automatically; do not reimport published workflows. Keep Docker running for notifications and the daily overdue reminders at **09:00 UTC**.

See [automation/README.md](automation/README.md) for troubleshooting, stopping services, and recovery.

## Gmail setup

Enable Google two-step verification and create an app password. Add these variables to the **Convex development deployment**, keeping `EMAIL_ENABLED=false` initially:

| Variable             | Value                                      |
| -------------------- | ------------------------------------------ |
| `GMAIL_USER`         | Sender Gmail address                       |
| `GMAIL_APP_PASSWORD` | Google app password                        |
| `CLERK_SECRET_KEY`   | Same Clerk secret used by Next.js          |
| `APP_URL`            | `http://localhost:3000`                    |
| `EMAIL_ENABLED`      | Set to `true` after the check below passes |

```sh
npx convex run email:check '{}'
```

The check does not send an email. Once enabled, create a new borrow request to test delivery.

## Architecture

- **Next.js, React and shadcn/ui:** pages, forms and the notification bell.
- **Clerk:** authentication and account management.
- **Convex:** application data, permissions, reservations and live updates.
- **n8n:** request notifications, daily overdue reminders and error reporting.
- **Gmail:** optional email delivery from Convex.

Loan changes create durable events. n8n processes them through signed callbacks, and Convex records notifications without duplicates. PostgreSQL stores n8n configuration; application records stay in Convex.

The UI separates session handling (`lendloop-app.tsx`), page orchestration (`application-content.tsx`), and dialog workflows (`application-dialogs.tsx`). Shared validation keeps browser feedback consistent with backend rules; the backend remains authoritative.

| Decision                                           | Reason and tradeoff                                                                                                        |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Convex owns loans and reservations                 | Transactions prevent overlapping approvals. n8n outages can delay notifications without undoing a committed loan.          |
| Durable outbox with bounded retries                | Events survive transient failures. Exhausted events require operator review and audited replay.                            |
| Separate verifier and signer                       | n8n does not hold signing keys or recipient addresses. The extra services require deployment and key management.           |
| Clerk manages authentication; Convex manages roles | Permissions are checked with application data on every protected operation. MFA enrollment remains an account setup step.  |
| Per-request CSP nonces                             | Scripts require an approved nonce. Pages render dynamically, and inline styles remain allowed for Clerk and UI components. |

Admins manage roles under **Administration → Users**. Changes require confirmation, are audited, and cannot remove the last admin. For the first admin only, set `ADMIN_BOOTSTRAP_ENABLED=true` and `ADMIN_BOOTSTRAP_IDENTITY` to the intended user's exact Convex `identity` in the deployment environment, run `npx convex run viewer:bootstrapAdmin '{"identity":"USER_IDENTITY"}'`, then disable the flag. Later role changes use the UI.

## Security and data minimization

- Convex checks ownership, loan participation and administrator roles on the server.
- Reservation transactions and revision checks prevent overlapping approvals and stale edits.
- Automation requests are signed and protected against replay. The n8n editor stays local.
- Guests see only tool names and categories. Private loans and notifications are restricted to authorized users.
- n8n receives opaque references rather than names, email addresses or email bodies. Execution payload saving is disabled.
- Email recipients come from verified Clerk addresses. Profiles store a display name and optional photo; a display name can fall back to an email address.
- There are no structured fields for home addresses, phone numbers, location or payments. Free-text fields can still contain personal information.
- Secrets and session files are Git-ignored. Never put private keys in `NEXT_PUBLIC_*` variables.
- A strict nonce-based Content Security Policy protects scripts while allowing the configured Convex HTTPS/WebSocket connection and Clerk authentication. [Clerk's CSP guidance](https://clerk.com/docs/guides/secure/best-practices/csp-headers) explains the integration.

Before production, enable MFA in Clerk and enroll every administrator through **Manage account → Security**. Confirm that a fresh sign-in requires a second factor; the current role checks alone do not enforce MFA enrollment. See [Clerk's authentication settings](https://clerk.com/docs/guides/configure/auth-strategies/sign-up-sign-in-options).

Loan history and delivery records currently have no automatic deletion policy. Gmail delivery is not guaranteed exactly once; uncertain sends require review before retrying.

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Live member/admin browser tests require saved Clerk sessions and are skipped when these are absent.

## Running in production

I would deploy the frontend behind HTTPS, use production Clerk and Convex environments with separate credentials, and replace local Docker hosting and the temporary tunnel with an always-on automation host and stable HTTPS endpoint. The n8n editor and internal services would remain private.

Before launch, I would enforce administrator MFA, configure secret rotation, add external failure alerts, test encrypted backup restoration, and define a retention policy for user records. I would also run the authenticated browser tests against a staging environment and verify notification delivery and recovery after an outage. Gmail sends with uncertain outcomes would require review before retrying.

See the [automation production runbook](automation/README.md#production-readiness) for operational details.

Third-party licences: [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
