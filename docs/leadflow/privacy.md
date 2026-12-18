# LeadFlow — Privacy & Trust Centre

The Privacy & Trust Centre (`privacy_requests` table, migration `075`)
gives operators a single, audited place to track **data-subject
requests** — the "right to access / erase / correct / object" style
obligations that appear in modern privacy law. It is deliberately
simple: the platform records _that_ a request exists, its status, and
who handled it. Fulfilment (exporting or deleting the underlying
records) is a human-in-the-loop operation on the operator's own data.

## Request kinds

| `kind`       | Meaning                                   |
| ------------ | ----------------------------------------- |
| `access`     | Subject wants a copy of their data.       |
| `deletion`   | Subject wants their data erased.          |
| `correction` | Subject disputes data and wants it fixed. |
| `objection`  | Subject objects to a processing activity. |

## Status lifecycle

```
 pending ──▶ in_progress ──▶ completed
    │             │
    └─────────────┴──────▶ rejected
```

- Filed as `pending` by any **agent+** user (`customers.write` gated).
- Moved to `in_progress` / `completed` / `rejected` by a user with
  `privacy.manage` (admin/owner), via `PATCH /api/privacy/requests/[id]`.
- Every creation and status change is written to the audit trail
  (`privacy.created`, `privacy.status_changed`).

## API

| Method  | Path                         | Auth                                     |
| ------- | ---------------------------- | ---------------------------------------- |
| `GET`   | `/api/privacy/requests`      | agent+ (RLS-scoped to account)           |
| `POST`  | `/api/privacy/requests`      | agent+ (`customers.write`), rate-limited |
| `PATCH` | `/api/privacy/requests/[id]` | admin/owner (`privacy.manage`)           |

Creation validates `kind` against the allowed set and the optional
`subject_email` against a basic email regex. `subject_ref` is free-form
text linking to the internal record (contact id, employee email, …) so
the table stays decoupled from any one module's schema.

## Jurisdictions

LeadFlow is built for markets including **Kenya** (the Data Protection
Act, 2019), the **EU/UK** (GDPR), and other frameworks that grant
data-subject rights. The Centre is jurisdiction-**aware** but not
jurisdiction-**prescriptive**: it does not hard-code statutory
timeframes, lawful-basis logic, or automated erasure. Each operator is
responsible for:

- mapping a request to the correct legal basis and deadline in their
  jurisdiction;
- actually fulfilling it against the relevant records (contacts,
  conversations, deals, tasks, and so on);
- retaining the audit trail as evidence of handling.

> **Not legal advice.** The Privacy & Trust Centre is an operational
> tool, not a compliance certification. Consult qualified counsel for
> obligations under the Kenya DPA, GDPR, or any other applicable law.
> LeadFlow does not claim "production-approved" compliance for any
> specific jurisdiction.

## Data minimisation

- Only the fields needed to track the request are stored
  (`subject_name`, `subject_email`, `subject_ref`, `notes`).
- Viewer roles have **no** access to the Centre by design — only
  agents and above can see or file requests.
