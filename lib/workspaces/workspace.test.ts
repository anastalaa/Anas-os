import { describe, expect, it } from "vitest";
import { slugifyWorkspaceName, validateWorkspaceInput } from "./workspace";

describe("slugifyWorkspaceName", () => {
  it("lowercases and hyphenates", () => {
    expect(slugifyWorkspaceName("My Family HQ")).toBe("my-family-hq");
  });

  it("strips accents and punctuation", () => {
    expect(slugifyWorkspaceName("Café — Cuisine & Co.")).toBe("cafe-cuisine-co");
  });

  it("collapses repeated separators and trims hyphens", () => {
    expect(slugifyWorkspaceName("  --ANAS   OS--  ")).toBe("anas-os");
  });
});

describe("validateWorkspaceInput", () => {
  const valid = {
    name: "Personal",
    slug: "personal",
    type: "PERSONAL",
    description: "My private workspace",
  };

  it("accepts a valid workspace and trims fields", () => {
    expect(
      validateWorkspaceInput({ ...valid, name: "  Personal  " }),
    ).toEqual({
      ok: true,
      value: valid,
    });
  });

  it("rejects short names, bad slugs, and unknown types together", () => {
    const result = validateWorkspaceInput({
      name: "A",
      slug: "Bad Slug!",
      type: "PUBLIC",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(3);
    }
  });

  it("rejects slugs with leading, trailing, or double hyphens", () => {
    for (const slug of ["-personal", "personal-", "per--sonal"]) {
      expect(validateWorkspaceInput({ ...valid, slug }).ok).toBe(false);
    }
  });

  it("rejects overlong descriptions", () => {
    expect(
      validateWorkspaceInput({ ...valid, description: "x".repeat(501) }).ok,
    ).toBe(false);
  });
});
