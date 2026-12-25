import { describe, expect, it } from "vitest";
import {
  estimateCostMicros,
  parseProviderReply,
  readProviderConfig,
} from "./provider";

describe("readProviderConfig", () => {
  it("stays disabled until the owner enables it with key and model", () => {
    const config = readProviderConfig({});
    expect(config.enabled).toBe(false);
    expect(config.missing).toContain("AI_PROVIDER_ENABLED=true");
    expect(config.missing).toContain("AI_API_KEY");
    expect(config.missing).toContain("AI_MODEL");
  });

  it("enables only with flag, key, and model together", () => {
    const config = readProviderConfig({
      AI_PROVIDER_ENABLED: "true",
      AI_API_KEY: "sk-test",
      AI_MODEL: "some-model",
      AI_MONTHLY_BUDGET_MICROS: "5000000",
    });
    expect(config.enabled).toBe(true);
    expect(config.baseUrl).toBe("https://api.openai.com/v1");
    expect(config.monthlyBudgetMicros).toBe(5000000);
  });

  it("never enables on a key alone", () => {
    expect(
      readProviderConfig({ AI_API_KEY: "sk-test", AI_MODEL: "m" }).enabled,
    ).toBe(false);
  });
});

describe("estimateCostMicros", () => {
  it("computes deterministic integer cost", () => {
    expect(
      estimateCostMicros(
        { inputCostMicrosPer1k: 150, outputCostMicrosPer1k: 600 },
        2000,
        500,
      ),
    ).toBe(600);
  });
});

describe("parseProviderReply", () => {
  it("keeps a valid executable proposal", () => {
    const reply = parseProviderReply(
      JSON.stringify({
        answer: "I propose creating that task.",
        proposal: {
          action_type: "CREATE_TASK",
          payload: { title: "Commander les produits" },
        },
      }),
    );
    expect(reply.proposal?.actionType).toBe("CREATE_TASK");
  });

  it("drops sensitive or invalid proposals instead of trusting the model", () => {
    const sensitive = parseProviderReply(
      JSON.stringify({
        answer: "Deleting now.",
        proposal: { action_type: "DELETE_RECORD", payload: {} },
      }),
    );
    expect(sensitive.proposal).toBeNull();

    const invalid = parseProviderReply(
      JSON.stringify({
        answer: "Ok",
        proposal: { action_type: "CREATE_TASK", payload: { title: "x" } },
      }),
    );
    expect(invalid.proposal).toBeNull();
  });

  it("falls back to plain text when the reply is not JSON", () => {
    const reply = parseProviderReply("Here is a plain answer.");
    expect(reply.answer).toBe("Here is a plain answer.");
    expect(reply.proposal).toBeNull();
  });
});
