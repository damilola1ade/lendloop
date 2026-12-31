# LendLoop

A neighborhood tool-lending app with listings, borrow requests, approvals, returns, a notification bell, and email reminders.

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

### 1. Install

```sh
nvm use
npm ci
```

### 2. Configure authentication and the backend

Create a Clerk application and enable its **Convex integration**. Add your Clerk keys to `.env.local`:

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

Start Convex and select your project:

```sh
npx convex dev
```

The CLI adds `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` to `.env.local`. Leave it running.

### 3. Start the app

In another terminal:

```sh
npm run dev
```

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

Keep Docker running. After a restart, run `automation:up` and `automation:connect` again; do not reimport published workflows. Overdue reminders run daily at **09:00 UTC**.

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

Before production, replace the temporary tunnel, configure production credentials and an HTTPS app URL, and establish backups, monitoring and a data-retention policy.

Third-party licences: [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
