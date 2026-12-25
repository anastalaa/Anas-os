import { describe, expect, it } from "vitest";
import {
  generateInvitationToken,
  hashInvitationToken,
  isPlausibleInvitationToken,
  validateInvitationInput,
} from "./invitation";

describe("validateInvitationInput", () => {
  it("normalizes email and accepts a member invite", () => {
    expect(
      validateInvitationInput({
        email: "  Sara@Example.com ",
        role: "MEMBER",
        inviterIsOwner: false,
      }),
    ).toEqual({ ok: true, value: { email: "sara@example.com", role: "MEMBER" } });
  });

  it("never allows inviting an OWNER", () => {
    expect(
      validateInvitationInput({
        email: "sara@example.com",
        role: "OWNER",
        inviterIsOwner: true,
      }).ok,
    ).toBe(false);
  });

  it("only the owner can invite an ADMIN", () => {
    expect(
      validateInvitationInput({
        email: "sara@example.com",
        role: "ADMIN",
        inviterIsOwner: false,
      }).ok,
    ).toBe(false);
    expect(
      validateInvitationInput({
        email: "sara@example.com",
        role: "ADMIN",
        inviterIsOwner: true,
      }).ok,
    ).toBe(true);
  });

  it("rejects invalid emails", () => {
    expect(
      validateInvitationInput({
        email: "not-an-email",
        role: "VIEWER",
        inviterIsOwner: true,
      }).ok,
    ).toBe(false);
  });
});

describe("invitation tokens", () => {
  it("generates 43-char base64url tokens that differ each time", () => {
    const first = generateInvitationToken();
    const second = generateInvitationToken();
    expect(first).toHaveLength(43);
    expect(isPlausibleInvitationToken(first)).toBe(true);
    expect(first).not.toBe(second);
  });

  it("hashes to 64 hex chars, deterministically", async () => {
    const token = generateInvitationToken();
    const hash = await hashInvitationToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashInvitationToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });
});
