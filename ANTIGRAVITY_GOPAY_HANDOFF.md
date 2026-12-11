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
- The feature branch is separate from `main`; its changes are not live on the
  production VPS unless reviewed, merged to `main`, and deployed successfully.
- The code and deployment have not been tested against the live VPS. No live
  secrets were changed and no deployment was performed.
- The focused payment-attempt tests pass and `npx tsc --noEmit --pretty false`
  passes after a review-driven follow-up fix. `git diff --check` passes.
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
4. Review the final diff, including webhook and admin reconciliation paths.
   Commit the intended files on the existing feature branch, then push and open
   a PR to `main` (or use the repository's normal review process). Do not push
   unreviewed payment code directly to `main`.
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
