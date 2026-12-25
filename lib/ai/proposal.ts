export const AI_ACTION_TYPES = [
  "CREATE_TASK",
  "CREATE_NOTE",
  "UPDATE_TASK_STATUS",
  "DELETE_RECORD",
  "EXPORT_DATA",
  "SHARE_WORKSPACE",
  "EXTERNAL_SEND",
] as const;
export type AiActionType = (typeof AI_ACTION_TYPES)[number];

export type AiRiskLevel = "LOW" | "MEDIUM" | "HIGH";

/** Action types the execute function can actually perform today. */
export const EXECUTABLE_ACTION_TYPES: AiActionType[] = [
  "CREATE_TASK",
  "CREATE_NOTE",
  "UPDATE_TASK_STATUS",
];

/**
 * Deterministic risk classification. The model (or local parser) never
 * decides its own risk level: sensitive actions are HIGH by construction
 * and always need a recorded human approval before execution.
 */
export function riskForAction(actionType: AiActionType): AiRiskLevel {
  switch (actionType) {
    case "CREATE_TASK":
    case "CREATE_NOTE":
      return "LOW";
    case "UPDATE_TASK_STATUS":
      return "MEDIUM";
    default:
      return "HIGH";
  }
}

export type ParsedIntent =
  | { kind: "create_task"; title: string }
  | { kind: "create_note"; title: string; body: string }
  | { kind: "complete_task"; query: string }
  | { kind: "search"; query: string };

/**
 * Local deterministic command parser. This is the placeholder brain until
 * an external provider is approved: it understands explicit commands and
 * otherwise treats the message as a workspace search. It cannot invent
 * actions — anything it proposes still goes through the approval queue.
 */
export function parseIntent(message: string): ParsedIntent {
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();

  const taskMatch = /^(?:task|tâche|tache|mohimma|مهمة)\s*:\s*(.+)$/is.exec(trimmed);
  if (taskMatch) return { kind: "create_task", title: taskMatch[1].trim() };

  const noteMatch = /^(?:note|ملاحظة)\s*:\s*(.+)$/is.exec(trimmed);
  if (noteMatch) {
    const rest = noteMatch[1].trim();
    const [firstLine, ...others] = rest.split("\n");
    return {
      kind: "create_note",
      title: firstLine.trim(),
      body: others.join("\n").trim(),
    };
  }

  const doneMatch = /^(?:done|complete|terminé|termine|salit|sali)\s*:\s*(.+)$/is.exec(
    trimmed,
  );
  if (doneMatch) return { kind: "complete_task", query: doneMatch[1].trim() };

  void lower;
  return { kind: "search", query: trimmed };
}

export function validateProposalPayload(
  actionType: AiActionType,
  payload: Record<string, unknown>,
): string[] {
  const errors: string[] = [];
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  if (
    (actionType === "CREATE_TASK" || actionType === "CREATE_NOTE") &&
    (title.length < 2 || title.length > 200)
  ) {
    errors.push("A title between 2 and 200 characters is required.");
  }
  if (actionType === "UPDATE_TASK_STATUS") {
    if (typeof payload.task_id !== "string" || payload.task_id.length < 32) {
      errors.push("A task id is required.");
    }
    if (
      typeof payload.status !== "string" ||
      !["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"].includes(payload.status)
    ) {
      errors.push("A valid task status is required.");
    }
  }
  if (!EXECUTABLE_ACTION_TYPES.includes(actionType)) {
    errors.push(
      "This action type can be proposed and reviewed, but execution is not implemented yet.",
    );
  }
  return errors;
}

export function summarizeProposal(
  actionType: AiActionType,
  payload: Record<string, unknown>,
): string {
  const title = typeof payload.title === "string" ? payload.title : "";
  switch (actionType) {
    case "CREATE_TASK":
      return `Create task: ${title}`;
    case "CREATE_NOTE":
      return `Create note: ${title}`;
    case "UPDATE_TASK_STATUS":
      return `Set task ${String(payload.task_title ?? payload.task_id ?? "")} to ${String(payload.status ?? "")}`;
    case "DELETE_RECORD":
      return "Delete a record (sensitive)";
    case "EXPORT_DATA":
      return "Export workspace data (sensitive)";
    case "SHARE_WORKSPACE":
      return "Share workspace access (sensitive)";
    case "EXTERNAL_SEND":
      return "Send something outside ANAS OS (sensitive)";
  }
}

/** Accent-insensitive normalization for permission-scoped retrieval. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesQuery(query: string, text: string): boolean {
  const words = normalizeText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  const haystack = normalizeText(text);
  return words.every((word) => haystack.includes(word));
}
