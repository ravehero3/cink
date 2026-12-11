# GoPay fix and VPS handoff

This note gives an IDE agent the context and safe next steps for finishing the
GoPay payment-abuse fix and updating the live GoPay configuration. It contains
no credential values. Do not add secrets to this file, the repository, prompts,
logs, screenshots, or chat.

## Current state

- Repository: `ravehero3/cink`.
- Working branch: `ravehero3-fix-gopay-payment-abuse`.
- The payment-abuse fix and this handoff are on the feature branch. Preserve
  the branch; do not reset, discard, rebase destructively, or overwrite it.
- The changes are committed and pushed. The GoPay PR is open against `main`;
  it has not been merged or deployed.
- The feature branch is separate from `main`; its changes are not live on the
  production VPS unless reviewed, merged to `main`, and deployed successfully.
- The code and deployment have not been tested against the live VPS. No live
  secrets were changed and no deployment was performed.
- The focused payment-attempt tests pass and `npx tsc --noEmit --pretty false`
  passes after a review-driven follow-up fix. `git diff --check` passes.
- `npx next build` passes with build-only dummy environment variables. Static
  generation logs database-unavailable warnings because this environment has
  no database connection; no database was accessed or changed.
- The GitHub Vercel Preview check still fails. The owner reported that the same
  check fails on recent `main` commits too. Vercel deployment logs were not
  accessible from this environment, so the exact remote failure is unknown.
  A Prisma `db push` against an unavailable Vercel database is a hypothesis,
  not a confirmed diagnosis.
- The owner relayed a read-only VPS inspection performed by Antigravity:
  Compose is `/home/ubuntu/apps/docker-compose.yml`; Cink uses
  `/home/ubuntu/apps/.env.cink` and `apps-cink-1`; Swag uses
  `/home/ubuntu/apps/.env.swag` and `apps-swag-1`. Both containers reported
  their GoPay client credentials as `SET`, but this does not establish whether
  the values are newly issued credentials. Cink's production GoPay mode was
  set. Swag had `NODE_ENV=production` but lacked `GOPAY_SANDBOX`, so its current
  code selects GoPay production mode. Neither site's live settings have been
  changed by this work.
- The same VPS report said both sites were healthy at inspection time, and
  Cink's most recent `main` deployment had succeeded. This is a point-in-time
  report, not a current health guarantee.
- `npm audit --omit=dev` reported 24 production dependency advisories in Cink
  (3 critical, 17 high, 4 moderate). Do not apply a blanket/force upgrade;
  triage and fix them in a separate reviewed change.
- A two-page GoPay incident-response PDF was available in that environment.
  Its contents were not copied into the repository or chat. Consult it locally
  if needed, and keep any credential values private.

## What changed

Payment creation now uses a PostgreSQL row lock and a persistent claim in
`Order.gopayData` to serialize an order's payment attempts. It verifies an
existing GoPay payment before reuse or replacement:

- Reuse a verified `CREATED` or `PAYMENT_METHOD_CHOSEN` payment.
- Permit a replacement only after GoPay reports `CANCELED` or `TIMEOUTED`.
- Treat `PAID`, unknown states, verification failures, and ambiguous provider
  outcomes as unsafe to retry.
- Keep a submitted claim when a POST may have succeeded but its result is
  uncertain, to prevent a second active payment from being created. Unsubmitted
  reservation claims are recoverable after two minutes; submitted claims are
  only cleared when the payment is safely reconciled.
- Provider network requests run outside database transactions. A verified
  `PAID` status also updates the order and triggers the established payment
  success side effects.

Webhook and admin payment reconciliation were guarded against updates based on
stale payment IDs. The GoPay status helper accepts a previously obtained access
token and has a request timeout. The code does not send a provider idempotency
key: none was found in the repository's existing integration.

Changed files:

- `.env.example`
- `DEPLOYMENT_GUIDE.md`
- `app/api/gopay/create-payment/route.ts`
- `app/api/gopay/webhook/route.ts`
- `app/api/admin/orders/[id]/check-payment/route.ts`
- `app/api/admin/orders/sync-payments/route.ts`
- `lib/gopay.ts`

Added files:

- `lib/gopay-payment-attempt.ts`
- `tests/gopay-payment-attempt.test.ts`
- `ANTIGRAVITY_GOPAY_HANDOFF.md` (this handoff)
- `lib/gopay-payment-success.ts`

## Code verification and delivery

1. Inspect `git status --short --branch` and `git diff`. Keep the existing
   payment fix intact. Do not stage unrelated changes or secret-bearing files.
2. In an environment with the repository's supported Node.js version, install
   dependencies with the existing lockfile (`npm ci`) if needed.
3. Run focused validation:

   ```sh
   npx tsx --test tests/gopay-payment-attempt.test.ts
   npx tsc --noEmit --pretty false
   git diff --check
   ```

   The focused test command currently has 5 passing tests, and the TypeScript
   check passes. Run the exact checks again after any further edits.
4. The intended changes are already committed and pushed on the feature branch
   and a PR to `main` is open. Review the current PR head, all changed files,
   check results, and any comments. Do not duplicate the work, push directly
   to `main`, merge, or deploy until the owner has reviewed the preview-check
   failure and authorized those actions.
5. The deployment workflow is `.github/workflows/main.yml`. It runs on pushes
   to `main` (and manual dispatch), SSHes to the Oracle VPS, fetches/resets the
   server checkout to `origin/main`, builds the `cink` Compose service, and
   recreates it. Pushing only this feature branch does **not** trigger the
   push-to-main deployment. Deployment occurs when the change reaches `main`
   and GitHub Actions runs successfully.
6. `.github/workflows/deploy.yml` is disabled and says to use `main.yml`.

## GoPay environment configuration

The application reads these exact environment variable names:

- `GOPAY_GOID`
- `GOPAY_CLIENT_ID`
- `GOPAY_CLIENT_SECRET`
- `GOPAY_ENVIRONMENT` (`production` for the live GoPay account)

The code uses `GOPAY_GOID` (no underscore between `GO` and `ID`). The `.env`
example and deployment guide were corrected to match. Do not use the old
`GOPAY_GO_ID` spelling.

The tracked `docker-compose.watchdog.yml` does not pass GoPay variables into
the `cink` container. The deployment workflow runs Compose from `~/apps` on
the VPS, and that actual Compose configuration is not available in this
repository checkout. Before changing anything, inspect the live Compose
configuration locally on the VPS and determine which Compose file and env file
the service actually uses. Do not assume the tracked watchdog Compose file is
the one used for deployment.

If the live Compose service uses environment interpolation from `~/apps/.env`,
ensure its `cink` service passes the four variables into the container, for
example:

```yaml
environment:
  - GOPAY_GOID=${GOPAY_GOID}
  - GOPAY_CLIENT_ID=${GOPAY_CLIENT_ID}
  - GOPAY_CLIENT_SECRET=${GOPAY_CLIENT_SECRET}
  - GOPAY_ENVIRONMENT=${GOPAY_ENVIRONMENT}
```

Merge these into the existing `environment` section rather than replacing
unrelated settings. Add/update the values only in the VPS's protected runtime
environment file or approved secrets manager. Source the new values directly
from the trusted GoPay account or incident-response material; never ask the
user to paste them into an IDE prompt, commit them, echo them, or include them
in command arguments.

The deployment guide historically described Vercel variables, but the
configured deployment workflow targets the Oracle VPS. For this live service,
use the actual VPS runtime configuration, not Vercel settings or GitHub Actions
secrets. The GitHub Actions secrets `ORACLE_HOST`, `ORACLE_USER`, and
`ORACLE_SSH_KEY` are deployment transport credentials, not GoPay credentials.

## Safe VPS procedure

The user has not authorized this handoff's IDE agent to connect to the VPS,
change live secrets, or deploy. Do not SSH, change production, or initiate a
deployment unless the user explicitly authorizes those actions in the current
task and an approved connection method is available. Never request or accept a
private SSH key, VPS password, or GoPay secret in chat.

If the user authorizes the operation, keep it limited to configuration and
deployment steps, and:

1. Confirm the target is the intended Oracle production VPS, the live Compose
   project directory, Compose file, service name, and env-file path. Do not
   print or paste the resolved Compose config because it may contain secrets.
2. Back up the current runtime configuration securely without displaying it
   or adding it to Git. Preserve existing unrelated environment settings and
   file ownership/permissions.
3. Update the four GoPay variables in the runtime env and make sure Compose
   passes them into `cink`. Protect the env file (for example, restrict it to
   its owning user) without changing ownership unexpectedly.
4. Verify only whether each variable is present in the running container;
   print names and `set`/`missing` status only, never values. If a value is
   missing, stop and fix the Compose/env wiring before proceeding.
5. Before deployment, confirm the reviewed code has reached `main` and the
   intended GitHub Actions workflow run is green. Do not deploy the feature
   branch's code by manually changing the server checkout.
6. Recreate only the `cink` application service using the confirmed Compose
   project and normal deployment procedure. Do not prune volumes, alter the
   database, or restart unrelated services.
7. Check the app health endpoint and container status. Avoid sharing raw logs;
   inspect them locally and redact any sensitive data before reporting.
8. Perform a live payment smoke test only with the user's approval, the
   correct production account, and a legitimate low-risk transaction. Confirm
   GoPay reports the expected payment and the app reconciles it correctly.
   Do not create test charges on a live account without explicit approval.
9. Report the exact code revision deployed, workflow result, health result,
   and whether all four variables are present, without revealing any values.

If a safe connection is not available, guide the user to perform these steps
locally instead; do not ask them to transfer credentials into the IDE.

## Antigravity IDE handoff

The user is on a different Mac from the Cink coding workspace. The feature
branch and this handoff are on GitHub so the IDE can read them from its own
checkout. The user says Antigravity already has a configured safe route to the
Oracle VPS. Do not request private-key contents or GoPay values in chat.

Paste this task into Antigravity:

> Work on `ravehero3/cink` and `ravehero3/swag`. Read
> `ANTIGRAVITY_GOPAY_HANDOFF.md` from the Cink feature branch
> `ravehero3-fix-gopay-payment-abuse` and check its open PR before making
> changes. The Cink GoPay payment-abuse fix is implemented; its focused tests
> and TypeScript check passed, but the latest Vercel preview check failed and
> must be diagnosed before the PR is considered merge-ready. Do not deploy the
> feature branch directly.
>
> A separate focused review of Swag found: (1) an unauthenticated order-notify
> route can mark an order paid using an unrelated GoPay payment ID without
> checking provider order number, amount, currency, or the stored payment ID;
> (2) payment/retry routes can create concurrent payments and retry clears the
> old payment ID without verifying terminal provider status; and (3) the retry
> route lacks authentication/ownership checks. A separate Swag fix branch/PR
> is being prepared; check GitHub for its latest state before duplicating or
> overwriting work. Swag deploys automatically when changes reach `main`, so
> do not merge or deploy without final checks.
>
> First, verify both PRs, CI, changed files, and repository state. Then use the
> configured SSH agent/key for read-only inspection of the Oracle VPS:
> determine which Compose project/config and runtime env file serve
> `ufosport.cz` (Cink) and `voodoo808.com` (Swag); report service names,
> deployment workflow status, env-file paths, and whether required GoPay
> variables are present, without printing their values. Do not run
> `docker compose config`, `docker inspect` environment output, `env`, or
> commands that echo secrets. Never paste secrets into chat, prompts, files,
> command arguments, or logs.
>
> Confirm from the owner/GoPay source whether the new credentials apply to
> Cink, Swag, or both; do not assume the merchant IDs/account or callback
> registrations are interchangeable. Cink expects `GOPAY_GOID`,
> `GOPAY_CLIENT_ID`, `GOPAY_CLIENT_SECRET`, and `GOPAY_ENVIRONMENT=production`.
> Swag's code reads `GOPAY_GOID`, `GOPAY_CLIENT_ID`, `GOPAY_CLIENT_SECRET`,
> and `GOPAY_SANDBOX=false` in production. Review each site's configured
> callbacks and production/sandbox mode.
>
> Do not edit the live env files, change GoPay credentials, merge PRs, trigger a
> deployment, or create a live charge until you have reported the read-only
> findings and the owner explicitly approves the exact production change. Once
> approved, preserve a permission-restricted backup, change only the approved
> GoPay variables in the actual runtime env file and ensure each Compose
> service passes them into its container. Confirm only `SET`/`MISSING` for
> variable presence, never values. Deploy reviewed code through the intended
> workflow from `main`, one site at a time; verify container/health status and
> workflow success. Do not prune volumes or touch database contents. A live
> payment smoke test requires separate explicit approval.
>
> Also note the Cink production dependency audit reported 24 advisories
> (`3 critical`, `17 high`, `4 moderate`); do not run broad or breaking
> dependency upgrades as part of GoPay deployment. Inventory and remediate
> those in a separately reviewed dependency-security change after checking
> exact advisories and compatibility.
