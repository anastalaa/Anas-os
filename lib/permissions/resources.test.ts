import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSION_ACTIONS } from "./actions";
import { RESOURCE_TYPES } from "./resources";

/**
 * TypeScript permission constants and SQL seed data are one contract.
 * This test fails when a resource or action exists in code but is never
 * seeded in a migration (the Phase 3 drift: 13 TS resources vs 5 in SQL,
 * and a COMMENT grant with no COMMENT permission row).
 */
const MIGRATIONS = [
  "0001_core_foundation.sql",
  "0002_role_permissions.sql",
  "0003_authorization_hardening.sql",
  "0004_phase3_phase4_hardening.sql",
];

const sql = MIGRATIONS.map((file) =>
  readFileSync(join(process.cwd(), "supabase", "migrations", file), "utf8"),
).join("\n");

describe("permission constants match SQL seed data", () => {
  it.each(RESOURCE_TYPES)("resource %s is seeded in migrations", (resource) => {
    expect(sql).toContain(`'${resource}'`);
  });

  it.each(PERMISSION_ACTIONS)("action %s is seeded in migrations", (action) => {
    expect(sql).toContain(`'${action}'`);
  });
});
