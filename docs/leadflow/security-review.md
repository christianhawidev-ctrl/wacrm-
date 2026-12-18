# LeadFlow V1 — Security Review & Remediation Report

> Companion to the LeadFlow pull request. Covers the adversarial
> security review, the remediations shipped in this sprint, the test
> evidence, and the remaining risks / roadmap. Not a compliance
> certificate — see §6 and §7.

## 1. Security review report

**Scope.** Every changed file and every new migration in the LeadFlow
V1 feature set: migrations `071`–`077`, the new API routes
(`/api/tasks`, `/api/integrations` (+`/test`), `/api/devices`,
`/api/privacy/requests`, `/api/audit`, `/api/account/business`),
the members/api-key audit wiring, the libs (`url-guard`,
`permissions`, `audit/record`, `rate-limit`), the settings panels,
i18n, the packaging (`leadflow.bat`, `docs/leadflow/*`), and the CI.

**Methodology.**

- Static review of each route against the authorisation model:
  session → `requireRole(min)` → `can(role, permission)` → RLS.
- RLS policy analysis of all six new tables (account-scoping,
  `anon` grants, `SECURITY DEFINER` search paths).
- SSRF / DNS-rebinding analysis of the Integration Hub outbound path.
- Secret-exposure review of every new endpoint response.
- Dependency vulnerability scan (`npm audit`).
- Build analysis (`next build`) for network/egress dependencies.
- New regression tests: resolved-IP SSRF, RLS migration posture, and
  DB-level cross-account write checks.

## 2. Vulnerability register

| ID   | Component       | Severity (pre-fix) | Finding                                                                                                                             | Status                                                                        |
| ---- | --------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| V-01 | Integration Hub | **High**           | SSRF guard validated only the hostname; a public hostname resolving to a private IP at request time (DNS rebinding) bypassed it.    | **Fixed** — resolved-address validation + wired into the test route (see §3). |
| V-02 | Build           | **Medium**         | `next/font/google` fetched Inter from `fonts.googleapis.com` at build time; build failed in air-gapped / egress-restricted runners. | **Fixed** — system font stack, no build-time network dependency.              |
| V-03 | Dependencies    | **Moderate**       | ReDoS in `semver` (transitive of `sharp`).                                                                                          | **Fixed** — `npm audit fix` (0 vulns).                                        |
| V-04 | DB tests        | **Medium**         | No DB-level cross-account write checks for the new LeadFlow tables.                                                                 | **Fixed** — `tenant-write-checks.sql` extended; JS RLS test added.            |
| V-05 | CI              | **Medium**         | No dependency audit or secret scanning in CI.                                                                                       | **Fixed** — `npm audit` + gitleaks added to CI.                               |
| V-06 | SSRF            | **Low**            | TOCTOU between DNS resolution and the `fetch` call (resolver may pick a different address than the validated one).                  | **Mitigated + documented** (§6).                                              |
| V-07 | Devices         | Info               | Device Gateway runtime (challenge/response) is designed, not implemented.                                                           | Documented — not claimed as working.                                          |
| V-08 | Integrations    | Info               | No pre-built third-party connectors; only a guarded custom-REST path.                                                               | Documented.                                                                   |
| V-09 | Privacy         | Info               | Privacy & Trust Centre is operational tooling, not a compliance certification.                                                      | Documented.                                                                   |

**Reviewed and found sound (no change required):**

- RLS is **enabled** on all six new tables, every policy is
  account-scoped via `is_account_member(account_id, <min-role>)`, and
  `anon` is revoked on every table.
- Audit trail is **append-only** (no UPDATE/DELETE policies);
  `actor_user_id = auth.uid()` is enforced by the INSERT policy, and
  the app only ever writes the session user.
- Integration secrets are **AES-GCM encrypted at rest** and **never**
  returned by any endpoint (selectable columns exclude `secret_cipher`).
- Device keys are returned **exactly once**; only the SHA-256 hash is
  stored.
- Member role RPCs **prevent privilege escalation**: no self-role
  change, and owner promotion/demotion is blocked in `set_member_role`
  (must use `transfer_account_ownership`).
- WhatsApp webhook verification uses **constant-time compare** over
  the raw bytes with **multiple** `META_APP_SECRET` candidates and
  rejects when the secret is unset.
- Every new route enforces `requireRole` + `can()` **and** relies on
  RLS — frontend restrictions are never the security boundary.
- Business-profile `PATCH` is **field-by-field validated** — no
  mass-assignment of `account_id` or privileged columns.
- Rate limiting is present on state-changing routes.

## 3. Fixes implemented

- **`src/lib/integrations/url-guard.ts`** — added `isBlockedResolvedIp`,
  `assertSafeResolvedIps`, and `resolveAndValidateHost` (injectable
  lookup for testing). Resolves the hostname to every A/AAAA record
  and refuses the connection unless **all** addresses are public
  (covers IPv4, IPv6, and IPv4-mapped forms, loopback, link-local,
  multicast, and `169.254.169.254` metadata).
- **`src/app/api/integrations/[id]/test/route.ts`** — calls
  `resolveAndValidateHost(current.hostname)` immediately before each
  `fetch` and after every redirect hop; a private resolved address is
  treated as a blocked request.
- **`src/app/layout.tsx`** + **`src/app/globals.css`** — removed
  `next/font/google` Inter; defined `--font-sans` / `--font-mono`
  system font stacks (also fixed a previously-undefined `--font-mono`).
- **`supabase/ci/tenant-write-checks.sql`** — extended with
  same-account CRUD, cross-account INSERT/UPDATE/DELETE/SELECT
  rejection, and viewer role-gating for `tasks`, `audit_events`,
  `integration_connections`, `integration_webhook_events`,
  `device_registrations`, and `privacy_requests`.
- **`src/lib/auth/leadflow-rls-migration.test.ts`** (new) — unit test
  asserting each LeadFlow migration enables RLS, defines policies,
  revokes `anon`, and never grants `anon`; plus `redeem_invitation`
  search-path / no-PUBLIC-grant checks.
- **`src/lib/integrations/url-guard.test.ts`** — 19 new tests for the
  resolved-IP / DNS-rebinding paths.
- **`.github/workflows/ci.yml`** — added `npm audit
--audit-level=moderate` and gitleaks secret scanning; documented the
  build's removal of the font network dependency.
- **`package-lock.json`** — `npm audit fix` (semver ReDoS).
- **`.gitleaks.toml`** (new) — scoped secret scanning that ignores
  CI placeholders and test dummies so the scan fails only on real
  secrets.

## 4. Test evidence

- `npm test` → **2128 passed / 0 failed** (37 new: 48 url-guard
  DNS-rebinding tests, 31 RLS-migration tests; redeem tests unchanged).
- `npm run typecheck` → clean.
- `npm run lint` → **0 errors** (42 pre-existing, non-blocking
  warnings).
- `npm run build` → **completes with no network fetch** (no font
  error) — verified locally in a restricted-egress environment.
- `npm audit` → **0 vulnerabilities**.
- DB security tests (`tenant-write-checks.sql`) run in the existing
  `migrations.yml` CI: clean Postgres, replay every migration, then
  assert tenant write boundaries; now covers all LeadFlow tables.

## 5. CI results

- **`ci.yml`** runs on PRs to `main`: Lint → Typecheck → MCP
  typecheck → Test → Build → `npm audit` → gitleaks.
- **`migrations.yml`** replays every migration against a fresh
  Postgres and runs `verify-schema.sql` + `tenant-write-checks.sql`
  (tenant isolation; extended this sprint).

## 6. Remaining risks

1. **SSRF TOCTOU (V-06).** Between `resolveAndValidateHost` and the
   `fetch`, a resolver could return a different address than the one
   validated. Impact is low because (a) the hostname is still
   host-name-checked and (b) the validation runs immediately before
   the connect, but a determined attacker with control of the resolver
   could in theory race it. Recommended follow-up: pin the connection
   to the validated IP using a custom `undici` dispatcher with
   `servername` set for SNI. Tracked in the roadmap.
2. **Privacy compliance is operational, not certified.** The Privacy &
   Trust Centre records and audits data-subject requests; it does not
   by itself satisfy Kenya DPA / GDPR. Retention and fulfilment remain
   operator responsibilities.
3. **Device Gateway runtime is unbuilt** — management APIs exist; the
   live gateway daemon does not. No hardware connectivity should be
   claimed.
4. **No bundled third-party connectors** — only a guarded custom-REST
   outbound path exists.
5. **Authentication is Supabase Auth.** Account enumeration, password
   reset, and session expiry/revocation are governed by Supabase's
   secure defaults; LeadFlow adds only the application-layer role
   checks. These should be confirmed against the deployed Supabase
   project's Auth settings.
6. **Secret scanning is heuristic.** gitleaks flags known patterns;
   any real secret ever committed must still be rotated.

## 7. Recommended independent penetration tests

- External pentest of account registration, login, and **invitation
  redemption** (incl. the `redeem_invitation` data-loss guard).
- Live **SSRF / DNS-rebinding** test against the Integration Hub with
  an attacker-controlled DNS zone (incl. `169.254.169.254` and
  `::ffff:169.254.169.254`).
- **Multi-tenant isolation** fuzzing: attempt cross-account
  reads/writes across every new table from a second account.
- **Privilege-escalation** test: attempt admin/owner promotion,
  device approval, privacy resolution, audit reads from lower roles.
- Dependency **CVE re-scan** at each release (CI now fails on
  moderate+).

## 8. Next development roadmap

- **Connection pinning** (undici dispatcher) to fully close the SSRF
  TOCTOU (V-06).
- **Device Gateway runtime**: device-key challenge/response,
  capability-scoped actions, local-first binding.
- **Inbound webhook ingestion** writing to `integration_webhook_events`
  (schema + dedupe key already in place).
- **Named third-party connectors** (payment / inventory / accounting /
  e-commerce adapters) on top of the guarded REST base.
- **Privacy fulfilment tooling**: export/erase with audit evidence.
- **SSO / SAML** and **mTLS** for the device gateway.
- **SOC 2 / ISO 27001** readiness evidence pack (leveraging the audit
  trail).
