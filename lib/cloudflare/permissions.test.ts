import { describe, expect, it } from "vitest";
import { roleHasPermission } from "./permissions";

describe("role permission matrix (ported from SQL seed)", () => {
  it("owner and admin have the full surface", () => {
    expect(roleHasPermission("OWNER", "purchase", "DELETE")).toBe(true);
    expect(roleHasPermission("ADMIN", "inventory", "EDIT")).toBe(true);
  });
  it("manager/member work inventory but only view purchasing", () => {
    expect(roleHasPermission("MANAGER", "inventory", "CREATE")).toBe(true);
    expect(roleHasPermission("MEMBER", "inventory", "EDIT")).toBe(true);
    expect(roleHasPermission("MANAGER", "purchase", "VIEW")).toBe(true);
    expect(roleHasPermission("MANAGER", "purchase", "CREATE")).toBe(false);
    expect(roleHasPermission("MEMBER", "supplier", "CREATE")).toBe(false);
  });
  it("collaborator has no inventory, supplier or purchasing access", () => {
    expect(roleHasPermission("COLLABORATOR", "inventory", "VIEW")).toBe(false);
    expect(roleHasPermission("COLLABORATOR", "supplier", "VIEW")).toBe(false);
    expect(roleHasPermission("COLLABORATOR", "purchase", "VIEW")).toBe(false);
    expect(roleHasPermission("COLLABORATOR", "task", "COMMENT")).toBe(true);
  });
  it("viewer is read-only", () => {
    expect(roleHasPermission("VIEWER", "inventory", "VIEW")).toBe(true);
    expect(roleHasPermission("VIEWER", "inventory", "CREATE")).toBe(false);
    expect(roleHasPermission("VIEWER", "task", "EDIT")).toBe(false);
  });
});
