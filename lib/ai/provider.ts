import {
  EXECUTABLE_ACTION_TYPES,
  validateProposalPayload,
  type AiActionType,
} from "./proposal";

export type ProviderConfig = {
  enabled: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  monthlyBudgetMicros: number;
  inputCostMicrosPer1k: number;
  outputCostMicrosPer1k: number;
  missing: string[];
};

/**
 * Server-only provider configuration. The provider stays OFF until the
 * owner explicitly enables it AND supplies a key and model through server
 * environment variables. Nothing here is ever sent to the browser.
 */
export function readProviderConfig(
  env: Record<string, string | undefined>,
): ProviderConfig {
  const missing: string[] = [];
  const enabledFlag = (env.AI_PROVIDER_ENABLED ?? "").toLowerCase() === "true";
  const apiKey = env.AI_API_KEY?.trim() ?? "";
  const model = env.AI_MODEL?.trim() ?? "";
  if (!enabledFlag) missing.push("AI_PROVIDER_ENABLED=true");
  if (!apiKey) missing.push("AI_API_KEY");
  if (!model) missing.push("AI_MODEL");

  const parseNonNegative = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
  };

  return {
    enabled: missing.length === 0,
    provider: env.AI_PROVIDER?.trim() || "openai-compatible",
    baseUrl: (env.AI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, ""),
    model,
    apiKey,
    monthlyBudgetMicros: parseNonNegative(env.AI_MONTHLY_BUDGET_MICROS, 0),
    inputCostMicrosPer1k: parseNonNegative(env.AI_INPUT_COST_MICROS_PER_1K, 0),
    outputCostMicrosPer1k: parseNonNegative(env.AI_OUTPUT_COST_MICROS_PER_1K, 0),
    missing,
  };
}

/** Deterministic cost estimate in micro-units of currency. */
export function estimateCostMicros(
  config: Pick<ProviderConfig, "inputCostMicrosPer1k" | "outputCostMicrosPer1k">,
  inputTokens: number,
  outputTokens: number,
): number {
  return Math.ceil(
    (inputTokens / 1000) * config.inputCostMicrosPer1k +
      (outputTokens / 1000) * config.outputCostMicrosPer1k,
  );
}

export function buildSystemPrompt(workspaceName: string): string {
  return [
    `You are the Operavia assistant for the private workspace "${workspaceName}".`,
    "Answer briefly and only from the workspace context provided. If the context does not contain the answer, say so plainly.",
    "You never execute actions. If the user asks to create a task or note, or to complete a task, you may propose exactly one action.",
    'Reply with strict JSON only: {"answer": string, "proposal": null | {"action_type": "CREATE_TASK" | "CREATE_NOTE" | "UPDATE_TASK_STATUS", "payload": object}}.',
    "CREATE_TASK payload: {title}. CREATE_NOTE payload: {title, body}. UPDATE_TASK_STATUS payload: {task_id, task_title, status} using a task_id from the context only.",
    "Never propose delete, export, share, or external-send actions. Never invent ids, prices, or facts.",
  ].join("\n");
}

export type ProviderReply = {
  answer: string;
  proposal: { actionType: AiActionType; payload: Record<string, unknown> } | null;
};

/**
 * Parse and sanitize a provider reply. A proposal is kept only when its
 * action type is on the executable allowlist and its payload validates;
 * anything else is dropped, never executed. The human approval queue is
 * still the next step for every kept proposal.
 */
export function parseProviderReply(raw: string): ProviderReply {
  const fallback: ProviderReply = {
    answer: raw.trim().slice(0, 4000) || "The provider returned an empty answer.",
    proposal: null,
  };
  let parsed: unknown;
  try {
    const jsonText = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    parsed = JSON.parse(jsonText);
  } catch {
    return fallback;
  }
  if (!parsed || typeof parsed !== "object") return fallback;
  const record = parsed as Record<string, unknown>;
  const answer =
    typeof record.answer === "string" && record.answer.trim()
      ? record.answer.trim().slice(0, 4000)
      : fallback.answer;

  const proposalRaw = record.proposal;
  if (!proposalRaw || typeof proposalRaw !== "object") {
    return { answer, proposal: null };
  }
  const proposal = proposalRaw as Record<string, unknown>;
  const actionType = proposal.action_type as AiActionType;
  const payload =
    proposal.payload && typeof proposal.payload === "object"
      ? (proposal.payload as Record<string, unknown>)
      : {};
  if (!EXECUTABLE_ACTION_TYPES.includes(actionType)) {
    return { answer, proposal: null };
  }
  if (validateProposalPayload(actionType, payload).length > 0) {
    return { answer, proposal: null };
  }
  return { answer, proposal: { actionType, payload } };
}
