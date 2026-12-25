import { describe, expect, it } from "vitest";
import { matchesNoteQuery, validateNoteInput } from "./note";

describe("validateNoteInput", () => {
  it("accepts a valid note", () => {
    expect(
      validateNoteInput({ title: "Service notes", body: "Lunch rush", noteType: "MEETING" }),
    ).toEqual({
      ok: true,
      value: { title: "Service notes", body: "Lunch rush", noteType: "MEETING" },
    });
  });

  it("rejects unknown types and overlong bodies", () => {
    expect(validateNoteInput({ title: "Ok title", noteType: "SECRET" }).ok).toBe(false);
    expect(
      validateNoteInput({ title: "Ok title", body: "x".repeat(20001), noteType: "NOTE" }).ok,
    ).toBe(false);
  });
});

describe("matchesNoteQuery", () => {
  const note = { title: "Café menu ideas", plainText: "Try the saffron crème brûlée" };

  it("matches accent-insensitively, all words required", () => {
    expect(matchesNoteQuery(note, "cafe brulee")).toBe(true);
    expect(matchesNoteQuery(note, "cafe pizza")).toBe(false);
    expect(matchesNoteQuery(note, "")).toBe(true);
  });
});
