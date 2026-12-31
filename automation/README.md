# Self-hosted LendLoop automation

The editor is **http://localhost:5678**. Three workflow exports are included. Import, publish, and connect them to your own development deployment, selected by `CONVEX_DEPLOYMENT` in `.env.local`:

- **LendLoop · Request notifications** receives signed events through the verifier, selects a template, calls the private signer and returns a committed Convex receipt.
- **LendLoop · Daily overdue reminders** runs at **09:00 UTC**. It pages 50 references at a time, handles one reminder at a time, retries transient delivery failures up to three times and records totals even for an empty run. A return can safely win the reminder race.
- **LendLoop · Automation error report** receives production failures from the other two workflows and records only an execution ID, operation and safe error code. It has no error workflow of its own, preventing recursion.

In the commands below, replace `YOUR_DEV_DEPLOYMENT` with your deployment name without the `dev:` prefix. The npm helpers read it from `.env.local` automatically and print the selected target before connecting.

The durable **in-app notification log** is shown in loan activity/details. Optional Gmail delivery sends new notifications from Convex after the logged receipt commits; n8n never sees addresses or email bodies. See [Gmail setup](../README.md#gmail-setup). One deliberate mismatched-template failure was recorded while verifying error handling; it is expected test evidence.

## Run and restart

```sh
npm run automation:up
npm run automation:status
npm run automation:connect
```

`automation:up` starts PostgreSQL, n8n, the verifier and the signer with persistent Docker volumes. `automation:connect` starts the optional Cloudflare Quick Tunnel, verifies that unsigned requests are rejected and other public routes return 404, updates the callback URL on the selected **development** deployment, and enables dispatch. It refuses production targets/deploy keys. It preserves signing keys and will fail rather than silently rotate mismatched keys.

Keep Docker Desktop and the machine running. Quick Tunnel hostnames are temporary and can change when the tunnel container restarts; run `automation:connect` again afterward. Local DNS here did not resolve the temporary hostname, so the connection helper can resolve **only that hostname** through Cloudflare DNS over HTTPS after `ENOTFOUND`. HTTPS certificate/SNI verification remains enabled, and no system DNS settings are changed. A named tunnel or stable hosted verifier is needed before treating this as production infrastructure. See [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

To stop local services, first pause dispatch on the intended development deployment, then stop Docker:

```sh
npx convex env set --deployment YOUR_DEV_DEPLOYMENT AUTOMATION_ENABLED false
npm run automation:down
```

`automation:down` removes containers and networking but preserves named volumes. Do not add `--volumes` unless you intend to erase local data. On restart, `automation:connect` verifies the endpoint and re-enables dispatch.

## Credentials and boundaries

The root `.env.local` is the single local configuration file for Next.js, the Convex CLI and Docker Compose. It is Git-ignored and has mode 0600. Alongside the app configuration, it holds the PostgreSQL password, n8n encryption key, separate inbound/outbound HMAC keys and two independent private-hop tokens. Keep it backed up with the PostgreSQL/n8n/replay volumes. Compose passes only the explicitly listed variables to each container; Clerk secrets are not passed to n8n or the adapters. Hosted Convex settings remain separate. No secret values appear in workflow JSON, expressions, code nodes, pinned data or verification reports.

The editor binds to loopback only. PostgreSQL and the signer have no published host port. The verifier binds to loopback on port 8787; the tunnel reaches only its allowlisted event endpoint. The verifier checks the exact raw bytes, timestamp, key ID and HMAC before forwarding to a fixed private n8n Production Webhook with Header Auth. SQLite replay claims survive restarts. The private signer checks a separate Header Auth token and accepts only five fixed operations targeting the configured `https://<deployment>.convex.site` origin. Neither listener accepts a caller-specified destination or forwarding headers. Redirects, oversized bodies, compressed requests and duplicate authentication headers are rejected. Public hops use HTTPS.

`shared/transport.ts` is the single protocol implementation. `automation/build.mjs` compiles it into the adapter image; its generated copy is ignored by Git. All application data and business idempotency remain in Convex. n8n credentials contain only private-hop tokens, encrypted with `N8N_ENCRYPTION_KEY`; signing keys are not available to workflow code. Execution payload saving is disabled. Failures are recorded through the redacted error workflow and structured Convex operation logs.

The verifier replay store is for this single local instance. Horizontal replicas would need a shared durable nonce store. For key rotation, pause dispatch and workflow execution, generate new per-direction keys/IDs privately, update both ends consistently, and reconnect; do not overwrite the encryption key for an existing n8n database. Retain old key material only for a documented short recovery window. The current local setup does not automatically manage overlapping rotation keys.

## Import and publish on a clean instance

1. Run `npm run automation:up` and create the local n8n owner account in the editor.
2. Run `npm run automation:import`. It imports three draft workflows into that owner's personal project and creates the two encrypted Header Auth credentials. Private values are piped into a temporary container file and removed after import.
3. Run `npm run automation:publish`, then `npm run automation:connect`.

Workflow exports are in `automation/workflows/`. Credential references are **LendLoop Private Webhook** and **LendLoop Private Signer**. The request webhook uses the first; all signer HTTP nodes use the second. Both application workflows reference **LendLoopErrorV1** in their settings. If importing through another instance's UI and IDs change, reconnect these credentials and reselect the error workflow in Settings before publishing. Do not put key values in node parameters.

The import helper refuses to replace already published LendLoop workflows. For an intentional update: pause dispatch, unpublish only these three workflows, import replacement drafts, review/publish, then reconnect. Existing unrelated workflows are untouched. Regenerate source exports with `node automation/generate-workflows.mjs` only when deliberately changing their definitions.

## Verification

```sh
npm test
npm run automation:verify
npm run automation:test-live
npm run automation:overdue
npx convex run --deployment YOUR_DEV_DEPLOYMENT automation:checkConnection '{}'
```

- `npm test`: frontend/backend/domain/transport tests plus adapter checks. It covers signatures, byte changes, nonces/replays, private-operation allowlists, missing configuration, recipient scope and idempotency. No live fixture seeding.
- `automation:verify`: creates a disposable n8n container/database, imports all exports/credentials into a clean instance, and executes the same overdue workflow against an authenticated local fixture. It tests three pages/101 items, a return, an empty heartbeat and a failed middle item with three attempts, then removes only the isolated test resources. Only test transport URLs and retry delays are changed; workflow logic is identical. It creates no fake loans in the application deployment.
- `automation:test-live`: uses existing request/approval events on the development deployment, confirms the intended recipient and one receipt per event, and retries with fresh signatures. It intentionally writes real development in-app delivery receipts; do not run against production.
- `automation:overdue`: executes a real manual overdue run against development data and checks its summary. It can create eligible reminder records. Repeated runs are deduplicated by the loan/day key.
- `automation:checkConnection`: an internal operator action. It reuses an already delivered event through the actual cloud dispatcher and returns whether the same receipt completes the round trip. It creates no additional notification and needs an existing delivered event.

Check scripts generate JSON reports and execution diagnostics in ignored `automation/.private/`.

For the walkthrough, make a new request with the borrower account and approve it as the lender. Check the respective loan activity and notification entries. The same event replay must not increase the number of delivery records. Confirm a return before rerunning reminders to verify it is skipped.

## Recovery

If notifications stop and the tunnel logs report `Unauthorized: Tunnel not found`, its temporary registration has expired even though the container is running. Restart it, reconnect the development callback, then check the signed round trip:

```sh
docker compose --env-file .env.local -f automation/compose.yaml --profile tunnel restart tunnel
npm run automation:connect
npm run automation:check
```

Events that already exhausted their retry budget remain failed and require the controlled replay below. Use a stable hosted verifier or persistent tunnel for reliable operation beyond local development.

A leased dispatcher waits for prior queued/leased revisions. HTTP 429, 409, timeouts and transient failures retry with fresh transport signatures while keeping the original event ID. Retries are bounded; delivery callback and outbox updates cannot overwrite an already committed receipt. A reconciler recovers due/abandoned leases and flags missed daily runs. Reminder item failures do not prevent later items from completing; a summary is saved before a permanent item failure is surfaced.

Inspect structured `operations`, `outbox` and `runs` in the development Convex dashboard. Resolve the actual configuration/network issue, then use the existing internal operator replay for an undelivered event:

```sh
npx convex run --deployment YOUR_DEV_DEPLOYMENT automation:replay '{"eventId":"COPY_THE_FAILED_EVENT_ID"}'
```

This retains the event's semantic key and writes an audit record. Delivered events are no-ops. Ordinary users cannot call this internal function. Avoid multiplying request-workflow retries with dispatcher retries: request HTTP nodes do not retry; the dispatcher owns their retry budget. Reminder callbacks use three bounded n8n attempts, where no outbox retry is involved.

## Production readiness

The supplied Compose stack is a local development deployment. A production host, DNS name, and credentials still need to be selected and provisioned.

1. Run the automation services on an always-on host with persistent storage and HTTPS. Use a stable verifier hostname or a named tunnel; expose only `/v1/events`. Keep the n8n editor behind private access, with PostgreSQL and the signer reachable only inside the service network. Verify that unsigned event requests fail and editor/health routes are unavailable through the public hostname.
2. Keep production credentials separate from development. Configure the production Convex deployment's `N8N_EVENTS_URL` to the stable HTTPS event URL and its matching directional keys. Set the signer's `CONVEX_SITE_URL` to that same deployment. Keep dispatch paused until the signed round trip passes. The local `automation:connect` helper deliberately refuses production; do not remove its guard to deploy.
3. Monitor unresolved Convex `operations`, failed/overdue `outbox` events, missed daily `runs`, and service health. Route alerts to an operator outside this n8n instance so an n8n outage cannot silence its own alert. Define who responds and how quickly; these alerts are not provisioned by this repository.
4. Back up Convex data, PostgreSQL, n8n storage, replay storage, and the matching n8n encryption/signing keys to encrypted storage outside the host. Test a restore in isolation with dispatch and email disabled before enabling schedules. Preserving database volumes alone does not prove recovery works.
5. After a service interruption, restore connectivity before considering replay. Inspect receipts first; replay only failed undelivered outbox events. Review uncertain SMTP sends separately because Gmail acceptance cannot guarantee exactly-once delivery. Record the incident and resolution in the operator log.

Use a separate test deployment to rehearse duplicate callbacks, a multi-page overdue run, a returned loan, an unreachable verifier, and recovery after restart. Existing automated checks cover these application behaviors; host failover and backup restoration need deployment-specific exercises. Set a retention period for loan/delivery records before accepting real user data.
