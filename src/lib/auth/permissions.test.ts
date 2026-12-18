import { describe, expect, it } from "vitest";

import { ACCOUNT_ROLES, type AccountRole } from "./roles";
import {
  PERMISSIONS,
  can,
  canAll,
  canAny,
  isPermission,
  permissionsFor,
} from "./permissions";

describe("permission matrix", () => {
  it("covers every role for every permission (no holes)", () => {
    for (const role of ACCOUNT_ROLES) {
      const granted = permissionsFor(role);
      for (const p of granted) {
        expect(PERMISSIONS).toContain(p);
        expect(can(role, p)).toBe(true);
      }
    }
  });

  it("is monotonically ordered by role rank: owner ⊇ admin ⊇ agent ⊇ viewer", () => {
    // Descending rank: each role must hold every permission the role
    // below it holds (viewer is the minimal, read-only set).
    const tiers: AccountRole[] = ["owner", "admin", "agent", "viewer"];
    for (let i = 1; i < tiers.length; i++) {
      const higher = new Set(permissionsFor(tiers[i - 1]));
      for (const p of permissionsFor(tiers[i])) {
        expect(
          higher.has(p),
          `${tiers[i - 1]} (higher rank) lacks ${p} that ${tiers[i]} grants`,
        ).toBe(true);
      }
    }
  });

  it("viewer is strictly read-only", () => {
    for (const p of permissionsFor("viewer")) {
      expect(p.endsWith(".read")).toBe(true);
    }
    expect(can("viewer", "customers.write")).toBe(false);
    expect(can("viewer", "customers.export")).toBe(false);
    expect(can("viewer", "settings.manage")).toBe(false);
    expect(can("viewer", "audit.read")).toBe(false);
  });

  it("agent can run operations but never configure the workspace", () => {
    expect(can("agent", "customers.write")).toBe(true);
    expect(can("agent", "broadcasts.manage")).toBe(true);
    expect(can("agent", "tasks.write")).toBe(true);
    expect(can("agent", "settings.manage")).toBe(false);
    expect(can("agent", "integrations.manage")).toBe(false);
    expect(can("agent", "devices.manage")).toBe(false);
    expect(can("agent", "apikeys.manage")).toBe(false);
    expect(can("agent", "privacy.manage")).toBe(false);
    expect(can("agent", "audit.read")).toBe(false);
    expect(can("agent", "customers.export")).toBe(false);
    expect(can("agent", "financial.read")).toBe(false);
    expect(can("agent", "employees.manage")).toBe(false);
  });

  it("admin holds every operational and configuration permission", () => {
    for (const p of [
      "settings.manage",
      "integrations.manage",
      "devices.manage",
      "privacy.manage",
      "audit.read",
      "apikeys.manage",
      "customers.export",
      "financial.read",
      "employees.manage",
    ] as const) {
      expect(can("admin", p)).toBe(true);
    }
  });

  it("owner equals admin for V1 (ownership ops live in roles.ts)", () => {
    expect([...permissionsFor("owner")].sort()).toEqual(
      [...permissionsFor("admin")].sort(),
    );
  });

  it("rejects unknown permission strings", () => {
    expect(isPermission("customers.read")).toBe(true);
    expect(isPermission("customers.teleport")).toBe(false);
    expect(isPermission(42)).toBe(false);
    expect(can("owner", "customers.teleport" as never)).toBe(false);
  });

  it("canAll / canAny compose correctly", () => {
    expect(canAll("agent", ["customers.read", "customers.write"])).toBe(true);
    expect(canAll("agent", ["customers.read", "settings.manage"])).toBe(false);
    expect(canAny("viewer", ["customers.write", "customers.read"])).toBe(true);
    expect(canAny("viewer", ["customers.write", "settings.manage"])).toBe(false);
  });
});
