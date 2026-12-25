import { describe, expect, it } from "vitest";
import { dueDateToTimestamp, isValidDateOnly, validateTaskInput } from "./task";

describe("validateTaskInput", () => {
  const valid = {
    title: "Prepare mise en place",
    description: "For dinner service",
    status: "TODO",
    priority: "HIGH",
    dueDate: "2026-12-31",
    assignedTo: "",
  };

  it("accepts and trims a valid task", () => {
    expect(validateTaskInput({ ...valid, title: "  Prepare mise en place  " })).toEqual({
      ok: true,
      value: valid,
    });
  });

  it("rejects bad status, priority, and impossible dates", () => {
    const result = validateTaskInput({
      ...valid,
      status: "DOING",
      priority: "URGENT",
      dueDate: "2026-02-30",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(3);
  });

  it("allows no due date", () => {
    expect(validateTaskInput({ ...valid, dueDate: "" }).ok).toBe(true);
  });
});

describe("date helpers", () => {
  it("validates real calendar dates only", () => {
    expect(isValidDateOnly("2026-12-31")).toBe(true);
    expect(isValidDateOnly("2026-02-30")).toBe(false);
    expect(isValidDateOnly("31/12/2026")).toBe(false);
  });

  it("stores due dates at midday UTC", () => {
    expect(dueDateToTimestamp("2026-12-31")).toBe("2026-12-31T12:00:00.000Z");
    expect(dueDateToTimestamp("")).toBeNull();
  });
});
