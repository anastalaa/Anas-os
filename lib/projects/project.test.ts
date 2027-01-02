import { describe, expect, it } from "vitest";
import { validateProjectInput } from "./project";

describe("validateProjectInput", () => {
  const valid = {
    name: "Operavia foundation",
    description: "Core platform",
    status: "ACTIVE",
    priority: "CRITICAL",
    startDate: "2026-12-24",
    targetDate: "2027-03-01",
  };

  it("accepts a valid project", () => {
    expect(validateProjectInput(valid)).toEqual({ ok: true, value: valid });
  });

  it("rejects target dates before start dates", () => {
    const result = validateProjectInput({
      ...valid,
      startDate: "2027-03-01",
      targetDate: "2026-12-24",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects unknown statuses", () => {
    expect(validateProjectInput({ ...valid, status: "RUNNING" }).ok).toBe(false);
  });
});
