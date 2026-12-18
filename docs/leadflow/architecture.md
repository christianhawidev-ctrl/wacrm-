# LeadFlow — Architecture

> LeadFlow V1 is a security-first Business Operations Platform built
> on the MIT-licensed [wacrm](https://github.com/ArnasDon/wacrm)
> WhatsApp CRM. This document covers the **LeadFlow-specific**
> modules added on top of the upstream CRM (shared inbox, contacts,
> pipelines, broadcasts, automations, AI assistant, public API, MCP
> server).

LeadFlow targets small and mid-sized businesses in Kenya, the wider
African market, and internationally. Every module is designed to run
**entirely inside the operator's own Supabase project** — no LeadFlow
service ever sees customer data.

## The tenet: data lives in your database

Every feature below is a thin application layer over PostgreSQL tables
owned by your `account_id`. There is no separate analytics pipeline, no
shadow datastore, no third-party sync that the operator cannot inspect.
This is what makes the platform auditable, exportable, and
regulator-friendly by construction.

```
 Next.js (App Router)  ──▶  Supabase (Postgres + Auth + RLS)
   app/api/*                ├─ tables owned by account_id
   components/settings/*    ├─ RLS policies (row scoping)
   lib/*                    └─ SECURITY DEFINER RPCs
```

## Modules

| Module                 | Tables (migrations)                                           | API surface                     | Settings panel |
| ---------------------- | ------------------------------------------------------------- | ------------------------------- | -------------- |
| Tasks                  | `tasks` (071)                                                 | `/api/tasks`                    | Tasks          |
| Audit trail            | `audit_events` (072)                                          | `/api/audit`                    | Audit          |
| Integration Hub        | `integration_connections`, `integration_webhook_events` (073) | `/api/integrations` (+ `/test`) | Integrations   |
| Device Gateway         | `device_registrations` (074)                                  | `/api/devices`                  | Devices        |
| Privacy & Trust Centre | `privacy_requests` (075)                                      | `/api/privacy/requests`         | Privacy        |
| Business profile       | `accounts.country/timezone/industry/...` (076)                | `/api/account/business`         | Business       |
| Account safety         | `redeem_invitation` extension (077)                           | —                               | —              |

## Authorization model

Two layers, both mandatory, never trusting the client:

1. **Row-Level Security (RLS).** Every account-scoped table carries
   `account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE
CASCADE` and RLS policies that scope rows to the caller's account.
   A request can only ever read or write its own account's rows.
2. **Operation allow-list.** On top of RLS, sensitive routes ask
   _what may this role do?_ via `can(role, permission)` from
   `src/lib/auth/permissions.ts`. The same predicates drive the UI
   (`useCan`), so a disabled button can never disagree with the API.
   See [employees-permissions.md](./employees-permissions.md).

Roles (mirrored by the Postgres `account_role_enum`):

- **owner** — full control, including ownership transfer and
  account deletion.
- **admin** — day-to-day administration, settings, integrations,
  devices, privacy, audit. Cannot delete the account.
- **agent** — runs operations (customers, broadcasts, automations,
  tasks, files privacy/integration/device requests). No config,
  exports, money, or employee management.
- **viewer** — read-only (customers, employees, reports).

## Account-deletion safety (why 077 exists)

When a user **redeems an invitation** to join another account, the old
(empty) account is deleted. To stop that from silently orphaning data,
`redeem_invitation` refuses if the old account holds _any_ row in any
account-scoped table. Migration `077_leadflow_redeem_guards.sql`
extends that check to the six LeadFlow tables
(`tasks`, `audit_events`, `integration_connections`,
`integration_webhook_events`, `device_registrations`,
`privacy_requests`), so a populated LeadFlow account can never be
joined-away.

## Audit everywhere

State-changing operations (member role changes, API-key lifecycle,
integration connect/revoke, device approve/revoke, privacy-request
status changes, business-profile edits) call `recordAuditEvent(...)`
(`src/lib/audit/record.ts`), writing a tamper-evident row to
`audit_events` with the actor, action (`member.role_changed`,
`api_key.created`, `integration.revoked`, `device.approved`,
`privacy.status_changed`, …), target, and metadata. The Audit panel
(`/api/audit`, `audit.read`) exposes this to admins+.

## Theming & i18n

LeadFlow ships its own default theme (`leadflow`, see
`src/lib/themes.ts`) and is localised into English, Brazilian
Portuguese, Latin-American Spanish, and Korean (`messages/*.json`).
The UI language is built in at build time via
`NEXT_PUBLIC_APP_LOCALE`.
