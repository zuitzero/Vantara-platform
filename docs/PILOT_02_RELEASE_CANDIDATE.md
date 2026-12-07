# Pilot 02 release candidate: isolated preparation and rehearsal

This candidate starts at `ca52f257c97abefa2ca1661db0984ce4fffc5562`.
Do not replace the running Pilot 02 checkout or database. Use a new native
PostgreSQL 18 cluster, fresh credentials and an independent checkout. No merge,
deployment, automatic preparation or renewal is implied by this runbook.

## Request activity and operational truth

Requests use the existing AuditLog writer in the same transaction as the status
change and guest notification. The existing `UPDATE` action with resource type
`guest_request` records server-derived actor/tenant, resource ID, previous status,
new status and the database timestamp. Failed writes roll back their success audit;
repeating the current status does not add a transition. No historical events are
backfilled and no migration is required.

A request and its housekeeping task have independent lifecycles, as documented in
ROOM_READINESS_V2. Close the assigned operational task explicitly, then close the
request when the hotel has fulfilled it. Do not claim that clicking Complete in
Requests physically completed housekeeping. This candidate does not invent a
state synchronizer, foreign-key link, event bus or automation-source migration.
PR #9 was inspected but not integrated: its source keys require a migration and
its original room model is obsolete. The legacy bearer POST still has no general
idempotency guarantee after a lost response; do not retry it blindly. Existing
Connect session protocol idempotency remains separately tested.

## Explicit, fail-closed preparation

`pnpm --filter @vantara/api demo:prepare` is an operator-only command. It never
runs at API startup. It requires an already migrated database and separately
provisioned roles; it cannot create roles, grants, schemas or markers.

Start from a clean environment, Node 22 and pnpm 10.15.0. Load secrets from a private
store directly into the command environment, never command arguments or terminal
history. Required variables:

- `NODE_ENV=test` or `development`, `VANTARA_ENV=local`.
- `PILOT01_DEMO=synthetic-local-only`, `PILOT01_PASSWORD` for both demo accounts.
- `DATABASE_URL`: limited direct `vantara_pilot01_demo`, database `vantara_pilot01`,
  literal `127.0.0.1`, explicit port, no connection overrides.
- `PILOT_RC_ADMIN_URL`: the same host/port/database, dedicated local
  `vantara_rc_provisioner` role with permission to attest identity and write fixtures.
- `PILOT_RC_IDENTITY_FILE`: absolute path to a private operator-issued JSON file
  outside Git, owner-only `0600`. It contains no password.

Identity file fields: `purpose: FC04_SYNTHETIC_RC`, `database: vantara_pilot01`,
`port` as a string, `systemIdentifier` as a string, and canonical absolute
`dataDirectory`. Obtain them through the authorized administrative Unix socket
of the new cluster. An identity file is an explicit local operator approval, not
cryptographic remote attestation. Keep the socket private and inspect the local
process that owns the port before issuing it. Native local PostgreSQL is required;
container volume paths are not automatically adopted.

Before writing, the helper verifies effective PostgreSQL version, data directory,
system identifier, role, address, port, database and synthetic marker. It rechecks
identity inside its Serializable transaction and takes the existing Pilot advisory
lock. It also verifies the limited runtime role using the original safety function.
It rejects port 5432, protected Pilot 01/01-R/02 data-directory names, remote URLs,
connection overrides, permissive identity files, unrelated accounts or any foreign
graph. Port 55432 alone does not establish identity. It can be used by a **new**
attested candidate only after a separately authorized safe stop frees it; do not
stop or reconfigure active Pilot 02 under this directive.

An empty database receives the existing Pilot account/hash and scenario builder.
An existing legacy Pilot graph can be extended only after full validation and
password verification. The explicit commercial graph allows precisely two local
LOBBY trials and two ACTIVE housekeeping profiles on the existing A/B administrator
memberships, consistent with the existing browser fixture. No Stripe customer,
subscription or payment integration is created. No additional login identities
are needed; the admin is also eligible for housekeeping in this synthetic scenario.
The legacy setup/reset guard remains strict by default and rejects this extended
fixture: use `demo:prepare`, not `demo:reset`, for its lifecycle.

If both hotels have CONFIRMED stays with more than 24 hours left, preparation is
idempotent. Otherwise it revokes previous demo access and appends two independent
scenarios with relative two-day windows. Prior rooms, guests, stays, requests,
work and audit remain intact. Friendly property names receive a numbered suffix
to avoid uniqueness collisions. Synthetic trial windows are refreshed when fewer
than two days remain. No SQL date patch, delete, truncate or database reset is used.
Every invocation is explicit. Do not put it in cron or an application startup hook.

The unchanged `pilot01-check.cjs --database-only` still requires port 55432. On
isolated concurrent test ports, the integration uses its original exported
`inspectDatabase` function with the actual test port, without changing the CLI
validation. Record this distinction. For a later standard-port rehearsal, first
obtain authorization for the controlled port handover and rerun the unchanged CLI.

## Production Web on loopback

The supported explicit local Web configuration is:

```sh
NODE_ENV=production
VANTARA_ENV=local
PILOT01_DEMO=synthetic-local-only
NEXT_PUBLIC_PILOT_LOCAL=synthetic-local-only
WEB_ORIGIN=http://127.0.0.1:3100
API_INTERNAL_URL=http://127.0.0.1:3101
NEXT_PUBLIC_API_URL=/api
NEXT_PUBLIC_REALTIME_URL=http://127.0.0.1:3101
NEXT_TELEMETRY_DISABLED=1
```

Build with these values, then `pnpm --filter @vantara/web start --hostname
127.0.0.1 --port 3100`. Public variables and rewrite destinations are bound at
build time: rebuild if origins change. The API uses its compiled build in the
existing local development security mode with `PORT=3101`, signup disabled and
guest protocol flags empty. Do not run API Cloud security in a fake local mode.
Use a clean environment without Stripe/email/production credentials. Apply the
operator's loopback-only network policy to both processes. No public/LAN bind,
tunnel or hosted Showroom is authorized.

Cloud validation remains strict by default; synthetic local production Web needs
all explicit flags and exact IPv4 loopback origins on distinct nonprivileged ports.
DM Sans and Space Grotesk are served from local licensed WOFF2 assets (including Spanish accents); no runtime font-provider requests are needed. No global diagnostics are disabled. `next start` has no dev status badge. An
explicit synthetic `next dev` may use supported `devIndicators: false`; Next still
surfaces errors. See [Next devIndicators documentation](https://nextjs.org/docs/pages/api-reference/config/next-config-js/devIndicators).

## Language and visual scope

Spanish is the default for login, main navigation, overview, inventory/stays,
Requests, housekeeping, Activity, notifications and legacy Connect. The language
selector retains English and stores only the language preference. User names,
messages, IDs, enums, API contracts and database values are not translated.
The experimental `/connect` shell, CRM, Billing and administrative creation forms
are outside this limited language slice; this is not a whole-product translation.

## Validation in a disposable target

Run API tests/build and Web tests/build. Against newly attested disposable data,
run `test:pilot-rc`; it tests safe preparation, idempotence, additive renewal and
rejection of identity drift/corrupt data. It preserves its synthetic history.
Run the guarded Pilot and Connect PostgreSQL suites in separate disposable databases,
never the active demo. The Connect HTTPS suite needs its disposable certificate;
the existing Linux Chromium HTTPS suite remains a CI gate.

For the browser regression, provide `PILOT02_PLAYWRIGHT` pointing to existing
Playwright tooling, optional `PILOT02_CHROMIUM_EXECUTABLE`, private absolute
`PILOT_RC_EVIDENCE_DIR` outside the repository, and the attestation/credentials
above. Explicitly invoke `test:pilot-rc-browser`. It creates three independent
contexts, performs A/Guest/B UI flow, assigns/starts/completes housekeeping, closes
the request separately, verifies actor/status audits and same-state retries,
checks tenant isolation and revokes access/signs out. Screenshots have no address
bar and mask bearer/password inputs; no HAR or storage state is exported.
Mobile viewport emulation does not count as a physical device test. Preserve all
attempts, including failed harness runs, and distinguish them from product failures.

For a new candidate rehearsal, create a **fresh** environment rather than importing
any test database or active Pilot data, generate new credentials, attest it, apply
only the official migration chain, prepare explicitly, build at fixed loopback
origins and run preflight/browser acceptance. Revalidate identity before stopping
only its recorded processes and `pg_ctl -D <new-directory> stop`. Preserve results.
No commercial certification or production authorization is granted by these tests.
