# LeadFlow — Security Model

LeadFlow is built security-first. This document describes the
defences that protect operator and customer data in the LeadFlow
modules. It assumes familiarity with the upstream wacrm security
posture (RLS, service-role usage, encrypted secrets).

## 1. Least privilege by default

- **RLS everywhere.** Every LeadFlow table is account-scoped
  (`account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE
CASCADE`) with RLS policies that limit every query to the caller's
  account. Cross-account reads/writes are impossible at the database
  layer, not just the app layer.
- **Permission allow-list.** Sensitive routes additionally call
  `can(role, permission)` before touching data. UI gating uses the
  same predicates, so the button state cannot disagree with the API.
  See [employees-permissions.md](./employees-permissions.md).
- **No client-supplied role/account.** Role and `account_id` always
  come from the profile row resolved by `getCurrentAccount()` /
  `requireRole(...)`, never from the request body.

## 2. Outbound URL guard (SSRF defence)

The Integration Hub lets an admin configure an outbound endpoint
("test connection", and future connector calls). A malicious or
mistaken URL could point the server at its own internals
(`127.0.0.1`, `169.254.169.254` cloud metadata, RFC1918 ranges). LeadFlow
defends in depth (`src/lib/integrations/url-guard.ts` + caller-side
controls):

1. **`assertSafeOutboundUrl`** rejects anything that is not
   `https://`, carries embedded credentials, uses a non-allow-listed
   port (only `443`/`8443`), is a single-label hostname, `localhost`,
   a `.local/.internal/.intranet/.lan` suffix, or a private/reserved
   IP — for **both** IPv4 and IPv6 (including IPv4-mapped forms such
   as `::ffff:127.0.0.1` and its compressed `::ffff:7f00:1`).
2. **`resolveAndValidateHost`** resolves the hostname to _every_ A/AAAA
   record and refuses the connection unless **all** resolved addresses
   are public. This is the DNS-rebinding defence: a public hostname that
   resolves to `10.0.0.1` / `169.254.169.254` at request time is
   refused. The Integration Hub connectivity test calls it immediately
   before each `fetch` and after every redirect hop (added in the
   security sprint — see `security-review.md`).
3. **DB constraint** — `base_url ~ '^https://'` on
   `integration_connections`.
4. **`redirect: 'manual'`** on the fetch — every redirect hop is
   re-validated (hostname **and** resolved address), so a public URL
   that 302s to `169.254.169.254` is refused.
5. **Timeout + response-size cap** on the caller.

**Residual risk (documented, not hidden):** there is a small TOCTOU
window between `resolveAndValidateHost` and the `fetch` call, where a
resolver could return a different address than the one validated. The
hostname check plus the immediate-before-connect validation keep the
window small; the recommended follow-up is to pin the connection to the
validated IP with a custom `undici` dispatcher (SNI set to the original
hostname). Treat "custom REST endpoint" as an **admin/owner-only**
capability (it already is), and keep the approved connector list to real
third parties.

## 3. Secret handling

- WhatsApp tokens and any stored credentials are encrypted with
  `ENCRYPTION_KEY` (AES-256-GCM). See
  [docs/encryption-key-rotation.md](../../docs/encryption-key-rotation.md).
- Inbound WhatsApp webhooks are authenticated by verifying the
  Meta `X-Hub-Signature-256` HMAC with `META_APP_SECRET` (supports a
  comma-separated list for multiple Meta Apps — see
  [docs/multi-waba.md](../../docs/multi-waba.md)).

## 4. Device credentials

`device_registrations` store only the **SHA-256 hash** of a device
key. The plaintext key is returned _exactly once_ at registration and
never persisted. Devices register in `pending` status and must be
**approved by an owner/admin** before they can connect — a revoked
device cannot reconnect. See
[hardware-connectors.md](./hardware-connectors.md).

## 5. Rate limiting

State-changing routes use the shared rate-limit middleware
(`src/lib/rate-limit.ts`, `RATE_LIMITS.crud`) keyed per user, including
privacy-request creation, to blunt abuse and accidental loops.

## 6. Audit trail (tamper-evident by scoping)

Every privileged mutation writes an `audit_events` row capturing the
actor, action, target, and metadata. Rows are account-scoped and
immutable from the app's perspective; they are surfaced read-only to
admins+ via `/api/audit`. The trail is the operator's evidence for
"who changed what, when" — useful for both internal review and
regulator questions.

## 7. Account-invitation data-loss guard

`redeem_invitation` deletes the caller's _old_ account when they join
a new one. It refuses if the old account still holds any data in any
account-scoped table — extended in migration `077` to cover the six
LeadFlow tables. This prevents a user from silently orphaning their
tasks, integrations, devices, privacy requests, or audit trail.

## 8. Threat model boundaries

- **Local device gateway protocol is designed, not yet
  implemented.** The schema, key hashing, and approval flow exist;
  the runtime gateway daemon that devices talk to is not part of this
  release. Do not depend on live device connectivity yet.
- **Third-party connectors are not bundled.** "Custom REST" is the
  only outbound path today; named vendor adapters are a future layer.
- **Privacy jurisdictions are configurable but not legal advice.**
  The Privacy & Trust Centre records data-subject requests; it does
  not itself satisfy any statute. See
  [privacy.md](./privacy.md).
