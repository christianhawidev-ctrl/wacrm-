# LeadFlow — Roles & Permissions Matrix

Authorization is two-layered (see
[architecture.md](./architecture.md)): **RLS** scopes every row to the
account, and a **permission allow-list** (`src/lib/auth/permissions.ts`)
decides _what an operation may do_. This document is the human-readable
matrix for that allow-list.

## Roles

| Role     | Who                                                                                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner`  | Account owner. Full control, incl. ownership transfer & account deletion.                                                                                              |
| `admin`  | Runs the business day-to-day: settings, integrations, devices, privacy, audit. Cannot delete the account.                                                              |
| `agent`  | Front-line operator: customers, broadcasts, automations, tasks, and can file privacy/integration/device requests. No configuration, exports, money, or employee admin. |
| `viewer` | Read-only: customers, employees, reports.                                                                                                                              |

## Permission matrix

`✓` = granted, `–` = denied.

| Permission            | owner | admin | agent | viewer |
| --------------------- | ----- | ----- | ----- | ------ |
| `customers.read`      | ✓     | ✓     | ✓     | ✓      |
| `customers.write`     | ✓     | ✓     | ✓     | –      |
| `customers.export`    | ✓     | ✓     | –     | –      |
| `financial.read`      | ✓     | ✓     | –     | –      |
| `employees.read`      | ✓     | ✓     | ✓     | ✓      |
| `employees.manage`    | ✓     | ✓     | –     | –      |
| `reports.read`        | ✓     | ✓     | ✓     | ✓      |
| `settings.manage`     | ✓     | ✓     | –     | –      |
| `apikeys.manage`      | ✓     | ✓     | –     | –      |
| `integrations.manage` | ✓     | ✓     | –     | –      |
| `devices.manage`      | ✓     | ✓     | –     | –      |
| `privacy.manage`      | ✓     | ✓     | –     | –      |
| `audit.read`          | ✓     | ✓     | –     | –      |
| `broadcasts.manage`   | ✓     | ✓     | ✓     | –      |
| `automations.manage`  | ✓     | ✓     | ✓     | –      |
| `tasks.write`         | ✓     | ✓     | ✓     | –      |
| `tasks.delete.any`    | ✓     | ✓     | –     | –      |

## Rules of the road

- **Routes decide first.** Every sensitive route calls
  `can(role, permission)` _before_ touching data and throws
  `ForbiddenError` on false. It never trusts a client-supplied role or
  `account_id` — those come from the resolved profile.
- **UI mirrors the API.** Buttons/gates use the same predicates via
  `useCan`, so the UI state cannot disagree with the server.
- **Resource-level restrictions layer on top.** Department/record-level
  limits (e.g. an agent who may edit only their own assigned tasks)
  are enforced _in addition to_ these account-wide grants and never
  _widen_ them.
- **Adding a permission is three edits:** one entry in `PERMISSIONS`,
  one row per role in `ROLE_PERMISSIONS`, and a test. Unknown
  role/permission combinations fail loudly in development.

## LeadFlow module → required permission

| Feature                            | Requires                              |
| ---------------------------------- | ------------------------------------- |
| Tasks (create/edit own)            | `tasks.write` (agent+)                |
| Tasks (delete anyone's)            | `tasks.delete.any` (admin/owner)      |
| Integrations (connect/revoke/test) | `integrations.manage` (admin/owner)   |
| Devices (approve/revoke/delete)    | `devices.manage` (admin/owner)        |
| Device registration                | agent+ (then waits for approval)      |
| Privacy requests (file)            | `customers.write` (agent+)            |
| Privacy requests (resolve)         | `privacy.manage` (admin/owner)        |
| Audit trail (read)                 | `audit.read` (admin/owner)            |
| Business profile (edit)            | `settings.manage` (admin/owner)       |
| Members / API keys (manage)        | `employees.manage` / `apikeys.manage` |
