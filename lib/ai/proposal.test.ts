import { describe, expect, it } from "vitest";
import {
  matchesQuery,
  parseIntent,
  riskForAction,
  summarizeProposal,
  validateProposalPayload,
} from "./proposal";

describe("riskForAction", () => {
  it("classifies sensitive actions as HIGH by construction", () => {
    expect(riskForAction("DELETE_RECORD")).toBe("HIGH");
    expect(riskForAction("EXPORT_DATA")).toBe("HIGH");
    expect(riskForAction("SHARE_WORKSPACE")).toBe("HIGH");
    expect(riskForAction("EXTERNAL_SEND")).toBe("HIGH");
  });

  it("classifies creates as LOW and status changes as MEDIUM", () => {
    expect(riskForAction("CREATE_TASK")).toBe("LOW");
    expect(riskForAction("CREATE_NOTE")).toBe("LOW");
    expect(riskForAction("UPDATE_TASK_STATUS")).toBe("MEDIUM");
  });
});

describe("parseIntent", () => {
  it("parses explicit task commands in several languages", () => {
    expect(parseIntent("task: Commander les produits")).toEqual({
      kind: "create_task",
      title: "Commander les produits",
    });
    expect(parseIntent("mohimma: Nsali l'inventaire")).toEqual({
      kind: "create_task",
      title: "Nsali l'inventaire",
    });
  });

  it("parses notes with a body", () => {
    expect(parseIntent("note: Idée menu\nTajine safran w citron")).toEqual({
      kind: "create_note",
      title: "Idée menu",
      body: "Tajine safran w citron",
    });
  });

  it("parses completion commands", () => {
    expect(parseIntent("done: inventaire")).toEqual({
      kind: "complete_task",
      query: "inventaire",
    });
  });

  it("treats anything else as search, never as an invented action", () => {
    expect(parseIntent("delete everything please")).toEqual({
      kind: "search",
      query: "delete everything please",
    });
  });
});

describe("validateProposalPayload", () => {
  it("requires titles for creates", () => {
    expect(validateProposalPayload("CREATE_TASK", { title: "x" })).toHaveLength(1);
    expect(
      validateProposalPayload("CREATE_TASK", { title: "Valid title" }),
    ).toHaveLength(0);
  });

  it("requires a task id and valid status for updates", () => {
    expect(
      validateProposalPayload("UPDATE_TASK_STATUS", { status: "DONE" }),
    ).toHaveLength(1);
    expect(
      validateProposalPayload("UPDATE_TASK_STATUS", {
        task_id: "12345678-1234-1234-1234-123456789abc",
        status: "NOPE",
      }),
    ).toHaveLength(1);
  });

  it("flags sensitive types as not yet executable", () => {
    const errors = validateProposalPayload("DELETE_RECORD", {});
    expect(errors.some((e) => e.includes("not implemented"))).toBe(true);
  });
});

describe("summarizeProposal and matchesQuery", () => {
  it("summarizes proposals for the approval queue", () => {
    expect(summarizeProposal("CREATE_TASK", { title: "Inventaire" })).toBe(
      "Create task: Inventaire",
    );
    expect(summarizeProposal("EXPORT_DATA", {})).toContain("sensitive");
  });

  it("matches accent-insensitively, all words required", () => {
    expect(matchesQuery("cafe brulee", "Café crème brûlée")).toBe(true);
    expect(matchesQuery("cafe chocolat", "Café crème brûlée")).toBe(false);
    expect(matchesQuery("", "anything")).toBe(false);
  });
});
