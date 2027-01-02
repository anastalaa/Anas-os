import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  hashPassword,
  isSessionValid,
  sha256Hex,
  verifyPassword,
} from "./auth";

describe("cloudflare auth core", () => {
  it("hashes and verifies passwords, rejects wrong ones", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored).toMatch(/^pbkdf2-sha256\$210000\$/);
    expect(stored).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("wrong password", stored)).toBe(false);
    expect(await verifyPassword("correct horse battery", "garbage")).toBe(false);
  });

  it("same password hashes differently each time (per-user salt)", async () => {
    const [a, b] = await Promise.all([hashPassword("pw123456"), hashPassword("pw123456")]);
    expect(a).not.toBe(b);
  });

  it("session token is random, stored only as hash, expires in 30 days", async () => {
    const now = new Date("2027-01-02T00:00:00Z");
    const session = await createSessionToken(now);
    expect(session.token).toHaveLength(64);
    expect(session.tokenHash).toBe(await sha256Hex(session.token));
    expect(session.tokenHash).not.toBe(session.token);
    expect(session.expiresAt).toBe("2027-02-01T00:00:00.000Z");
    expect(isSessionValid(session.expiresAt, now)).toBe(true);
    expect(isSessionValid(session.expiresAt, new Date("2027-02-02T00:00:00Z"))).toBe(false);
  });
});
