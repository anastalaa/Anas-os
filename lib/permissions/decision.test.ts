import { describe, expect, it } from "vitest";
import { decidePermission } from "./decision";

describe("decidePermission", () => {
  const base = {
    authenticated: true,
    isMember: true,
    resource: "task" as const,
    action: "VIEW" as const,
    hasPermission: true,
  };

  it("allows an authenticated member with permission", () => {
    expect(decidePermission(base)).toEqual({
      allowed: true,
      reason: "allowed",
    });
  });

  it("rejects unauthenticated access first", () => {
    expect(decidePermission({ ...base, authenticated: false })).toEqual({
      allowed: false,
      reason: "unauthenticated",
    });
  });

  it("rejects non-members", () => {
    expect(decidePermission({ ...base, isMember: false })).toEqual({
      allowed: false,
      reason: "not_member",
    });
  });

  it("rejects missing permissions", () => {
    expect(decidePermission({ ...base, hasPermission: false })).toEqual({
      allowed: false,
      reason: "missing_permission",
    });
  });

  it("blocks actions awaiting approval", () => {
    expect(decidePermission({ ...base, approvalRequired: true })).toEqual({
      allowed: false,
      reason: "sensitive_action_requires_approval",
    });
  });

  it.each(["DELETE", "EXPORT", "SHARE", "ADMIN"] as const)(
    "blocks sensitive action %s without recorded approval, even when the caller forgets approvalRequired",
    (action) => {
      expect(decidePermission({ ...base, action })).toEqual({
        allowed: false,
        reason: "sensitive_action_requires_approval",
      });
    },
  );

  it.each(["DELETE", "EXPORT", "SHARE", "ADMIN"] as const)(
    "allows sensitive action %s with recorded approval",
    (action) => {
      expect(
        decidePermission({ ...base, action, approvalGranted: true }),
      ).toEqual({
        allowed: true,
        reason: "allowed",
      });
    },
  );

  it("allows non-sensitive actions without approval", () => {
    for (const action of ["VIEW", "COMMENT", "CREATE", "EDIT"] as const) {
      expect(decidePermission({ ...base, action })).toEqual({
        allowed: true,
        reason: "allowed",
      });
    }
  });

  it("still blocks a non-sensitive action flagged approvalRequired until approval is granted", () => {
    expect(
      decidePermission({
        ...base,
        approvalRequired: true,
        approvalGranted: true,
      }),
    ).toEqual({
      allowed: true,
      reason: "allowed",
    });
  });
});
