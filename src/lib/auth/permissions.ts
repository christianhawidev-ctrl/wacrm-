// ============================================================
// Granular permission model — pure, unit-testable, no I/O.
//
// The four account roles (owner / admin / agent / viewer) stay the
// single source of *who the user is* (mirrored by the Postgres
// `account_role_enum` and the RLS `is_account_member` helper).
// This module answers the finer question: *what may that role do*
// with each class of resource — the server-side allow-list behind
// every sensitive route.
//
// Rules of the road
//   * Routes call `can(ctx.role, '…')` BEFORE touching data and
//     throw ForbiddenError on false. Never trust a client-supplied
//     role or account id — role comes from the profile row loaded
//     by getCurrentAccount(), account_id from that same row.
//   * UI gates use the same predicates (via use-can.ts) so the
//     button state can never disagree with the API.
//   * Resource-level / department-level restrictions are layered
//     on top of these account-wide grants (see docs/leadflow/
//     employees-permissions.md); they never widen a grant here.
//   * Adding a permission = one entry in PERMISSIONS + one row per
//     role in ROLE_PERMISSIONS + tests. Missing rows fail loudly
//     (can() throws for unknown combinations in dev).
// ============================================================

import { type AccountRole } from "./roles";

/** Every granular capability the application enforces. */
export const PERMISSIONS = [
  // Records
  "customers.read",
  "customers.write",
  "customers.export",
  // Money
  "financial.read",
  // People
  "employees.read",
  "employees.manage",
  // Insight
  "reports.read",
  // Workspace configuration
  "settings.manage",
  "apikeys.manage",
  "integrations.manage",
  "devices.manage",
  "privacy.manage",
  "audit.read",
  // Operations
  "broadcasts.manage",
  "automations.manage",
  "tasks.write",
  "tasks.delete.any",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Role → permissions allow-list. Owner is the union of admin plus
 * the ownership-only operations (kept here so a single table shows
 * the full matrix). Viewer is read-only; agent can run day-to-day
 * operations but never touches configuration, exports, money,
 * employees, or the audit trail.
 */
const ROLE_PERMISSIONS: Record<AccountRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: [
    "customers.read",
    "customers.write",
    "customers.export",
    "financial.read",
    "employees.read",
    "employees.manage",
    "reports.read",
    "settings.manage",
    "apikeys.manage",
    "integrations.manage",
    "devices.manage",
    "privacy.manage",
    "audit.read",
    "broadcasts.manage",
    "automations.manage",
    "tasks.write",
    "tasks.delete.any",
  ],
  agent: [
    "customers.read",
    "customers.write",
    "employees.read",
    "reports.read",
    "broadcasts.manage",
    "automations.manage",
    "tasks.write",
  ],
  viewer: ["customers.read", "employees.read", "reports.read"],
};

/** The full allow-list for a role (frozen copy — never mutate). */
export function permissionsFor(role: AccountRole): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

/**
 * Does `role` hold `permission`? The single decision point for
 * authorisation next to RLS — RLS guards rows, this guards
 * operations (exports, configuration changes, privileged reads).
 */
export function can(role: AccountRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** True when the role holds every listed permission. */
export function canAll(
  role: AccountRole,
  permissions: readonly Permission[],
): boolean {
  return permissions.every((p) => can(role, p));
}

/** True when the role holds at least one of the listed permissions. */
export function canAny(
  role: AccountRole,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((p) => can(role, p));
}

/**
 * Type guard for an unknown string — used when a permission arrives
 * from config/DB rather than a literal.
 */
export function isPermission(value: unknown): value is Permission {
  return (
    typeof value === "string" &&
    (PERMISSIONS as readonly string[]).includes(value)
  );
}
