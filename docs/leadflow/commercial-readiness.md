# LeadFlow — Commercial Readiness

LeadFlow V1 is positioned as a **premium, modular, security-focused
Business Operations Platform** for small and mid-sized businesses —
with first focus on **Kenya, the wider African market, and
international** SMBs that want one system for customers, employees,
processes, communication, and approved external systems.

## Two editions

| Edition                    | Model                | Who runs it                                        |
| -------------------------- | -------------------- | -------------------------------------------------- |
| **Self-Hosted Enterprise** | One-time purchase    | The customer, on their own Supabase project + VPS. |
| **Managed Enterprise**     | Managed subscription | LeadFlow operates it for the customer.             |

Both run the same codebase. Because all data lives in the customer's
own Supabase project (see
[architecture.md](./architecture.md)), self-hosting is a first-class,
not a fallback, path.

## What is shippable today (V1)

- **Tasks** — assignable follow-ups linked to contacts/deals, with
  status, priority, and due dates.
- **Integration Hub** — outbound, SSRF-guarded connector registry with
  webhook event capture (see [security.md](./security.md)).
- **Device Gateway** — device registration, key hashing, and
  approval/revocation workflow (runtime daemon is roadmap — see
  [hardware-connectors.md](./hardware-connectors.md)).
- **Privacy & Trust Centre** — data-subject request tracking and
  audit (see [privacy.md](./privacy.md)).
- **Audit trail** — tamper-evident, account-scoped event log.
- **Business profile** — country/timezone/industry/size on the
  account for localisation and reporting.
- **Granular permissions** — owner/admin/agent/viewer matrix with
  resource-level layering (see
  [employees-permissions.md](./employees-permissions.md)).
- **Branding** — the `leadflow` default theme and multilingual UI
  (English, Brazilian Portuguese, Latin-American Spanish, Korean).

## Pre-GA caveats (be honest with buyers)

- **Device connectivity is not live.** The management model ships;
  the gateway runtime does not. Do not sell "plug in your scanner
  today."
- **Third-party connectors are not bundled.** Only a guarded "custom
  REST" outbound path exists today.
- **Privacy Centre is operational, not certifying.** It records and
  audits requests; it does not by itself satisfy Kenya DPA / GDPR.
  See [privacy.md](./privacy.md).
- **SSRF residual risk** from DNS rebinding on custom endpoints —
  mitigated by the guard + owner/admin-only scope, but documented.

## Localisation & market fit

- UI ships in **en / es / pt / ko**; `NEXT_PUBLIC_APP_LOCALE` selects
  the build-time catalogue.
- Per-account country/timezone/industry powers localisation and
  reporting, supporting African and international deployments out of
  the box.

## Operations

- Install: [installation.md](./installation.md)
- Security posture: [security.md](./security.md)
- Licensing/key handling: [docs/encryption-key-rotation.md](../../docs/encryption-key-rotation.md),
  [docs/multi-waba.md](../../docs/multi-waba.md)
