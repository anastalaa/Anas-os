import type { SyncOperation } from "./outbox";

const HIDDEN_FIELDS = new Set([
  "id",
  "workspace_id",
  "created_by",
  "updated_by",
  "owner_id",
  "content",
]);

/** Human-readable summary of what a queued operation wanted to change. */
export function describeOperation(operation: SyncOperation): string {
  const tableLabel =
    operation.table === "tasks"
      ? "Task"
      : operation.table === "projects"
        ? "Project"
        : "Note";
  const name =
    (typeof operation.payload.title === "string" && operation.payload.title) ||
    (typeof operation.payload.name === "string" && operation.payload.name) ||
    operation.entityId.slice(0, 8);
  const verb =
    operation.type === "CREATE"
      ? "create"
      : operation.type === "DELETE"
        ? "delete"
        : "update";
  return `${tableLabel} ${verb}: ${name}`;
}

/** Changed fields worth showing in a conflict review, values truncated. */
export function visibleChanges(
  operation: SyncOperation,
): { field: string; value: string }[] {
  return Object.entries(operation.payload)
    .filter(([field]) => !HIDDEN_FIELDS.has(field))
    .map(([field, value]) => ({
      field,
      value:
        value === null || value === undefined
          ? "—"
          : String(value).length > 90
            ? `${String(value).slice(0, 90)}…`
            : String(value),
    }));
}

/**
 * "Keep mine": re-base the parked operation onto the server's current
 * version so the next sync applies it on top, deliberately and visibly.
 * Returns null when the server row is gone — then only discarding is honest.
 */
export function rebaseForKeepMine(
  operation: SyncOperation,
  serverVersion: number | null,
): SyncOperation | null {
  if (serverVersion === null) return null;
  return {
    ...operation,
    status: "PENDING",
    baseVersion: serverVersion,
    attempts: 0,
    lastError: null,
  };
}
