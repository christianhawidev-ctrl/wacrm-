# LeadFlow — Installation

LeadFlow runs as the Next.js app in this repository. There is nothing
to install _besides_ the app and a Supabase project. These steps assume
you already have a Supabase project (local or hosted).

## Prerequisites

- **Node.js ≥ 22.12.0** (`node -v`)
- **npm** (ships with Node)
- A **Supabase project** (Postgres + Auth). Hosted on
  supabase.com, or local via the Supabase CLI.
- (Windows users: double-click [`leadflow.bat`](../../leadflow.bat)
  at the repo root — it checks the prerequisites, creates
  `.env.local`, installs dependencies, and starts the dev server.)

## 1. Clone & install

```bash
git clone <your-fork-or-this-repo> leadflow
cd leadflow
npm install
```

## 2. Configure environment

Copy the example and fill in your Supabase keys:

```bash
cp .env.example .env.local
```

The variables LeadFlow actually reads are already documented in
`.env.example`. The two that matter for every feature:

- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` —
  Project Settings → API.
- `SUPABASE_SERVICE_ROLE_KEY` — server-side only (webhooks,
  automation engine, public-API auth). **Never** ship it to the
  client.
- `ENCRYPTION_KEY` — 64 hex chars (32 bytes, AES-256-GCM). Encrypts
  secrets such as WhatsApp tokens. Generate with
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
  Rotation procedure: [docs/encryption-key-rotation.md](../../docs/encryption-key-rotation.md).
- `META_APP_SECRET` — verifies the HMAC-SHA256 signature on inbound
  WhatsApp webhooks. Required for webhooks to be accepted.

No LeadFlow feature introduces a _new_ environment variable beyond
these.

## 3. Apply database migrations

All schema lives in `supabase/migrations`, ordered by number. Apply
them in order. With the Supabase CLI:

```bash
supabase db push
# or, against a hosted project:
supabase db push --linked
```

If you prefer the SQL editor, paste each file in `supabase/migrations`
in filename order. The LeadFlow migrations are:

| File                                | Adds                                                    |
| ----------------------------------- | ------------------------------------------------------- |
| `071_leadflow_tasks.sql`            | `tasks`                                                 |
| `072_leadflow_audit_log.sql`        | `audit_events`                                          |
| `073_leadflow_integrations.sql`     | `integration_connections`, `integration_webhook_events` |
| `074_leadflow_devices.sql`          | `device_registrations`                                  |
| `075_leadflow_privacy.sql`          | `privacy_requests`                                      |
| `076_leadflow_business_profile.sql` | `accounts` profile columns                              |
| `077_leadflow_redeem_guards.sql`    | extends `redeem_invitation` to guard the above          |

Migration `077` is **required** — without it the account-invitation
safety check does not know about the LeadFlow tables and the
`redeem-invitation-migration` test fails.

## 4. Run

```bash
npm run dev          # http://localhost:3000
```

Production build:

```bash
npm run build && npm run start
```

> **Build note:** `npm run build` fetches the Inter web font from
> Google Fonts at build time (declared in `src/app/layout.tsx` via
> `next/font/google`). On a host with no outbound access to
> `fonts.googleapis.com`, set `NEXT_PUBLIC_SITE_URL` and ensure font
> egress, or self-host the font. This is an upstream wacrm
> requirement, not specific to LeadFlow.

## 5. Verify

```bash
npm run lint        # 0 errors
npm run typecheck   # tsc --noEmit, clean
npm test            # vitest — 2091 specs
```

## 6. Open the panels

Sign in, open **Settings**, and you will find the new sections:
**Business**, **Integrations**, **Devices**, **Privacy**, **Audit**,
and a **Tasks** workspace item. Each section is gated by the
permission model in
[employees-permissions.md](./employees-permissions.md).
