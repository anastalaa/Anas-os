export const SYNC_TABLES = ["tasks", "projects", "notes"] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export type SyncOperationType = "CREATE" | "UPDATE" | "DELETE";
export type SyncOperationStatus = "PENDING" | "CONFLICT" | "FAILED";

export type SyncOperation = {
  id: string;
  userId: string;
  workspaceId: string;
  table: SyncTable;
  type: SyncOperationType;
  entityId: string;
  payload: Record<string, unknown>;
  /** Row version the edit was based on; null for creates. */
  baseVersion: number | null;
  status: SyncOperationStatus;
  attempts: number;
  createdAt: string;
  lastError: string | null;
};

export function isSyncTable(value: string): value is SyncTable {
  return SYNC_TABLES.includes(value as SyncTable);
}

/**
 * Merge a new operation into the pending queue for the same entity:
 * - CREATE then UPDATE  -> one CREATE with the merged payload
 * - CREATE then DELETE  -> nothing (it never reached the server)
 * - UPDATE then UPDATE  -> one UPDATE, latest fields, original baseVersion
 * - UPDATE then DELETE  -> one DELETE
 * Conflicted/failed operations are never merged away silently.
 */
export function coalesceOperations(
  existing: SyncOperation[],
  incoming: SyncOperation,
): SyncOperation[] {
  const sameEntity = (op: SyncOperation) =>
    op.table === incoming.table &&
    op.entityId === incoming.entityId &&
    op.workspaceId === incoming.workspaceId &&
    op.userId === incoming.userId &&
    op.status === "PENDING";

  const prior = existing.find(sameEntity);
  if (!prior) {
    return [...existing, incoming];
  }

  const rest = existing.filter((op) => op.id !== prior.id);

  if (prior.type === "CREATE" && incoming.type === "DELETE") {
    return rest;
  }
  if (prior.type === "CREATE" && incoming.type === "UPDATE") {
    return [
      ...rest,
      { ...prior, payload: { ...prior.payload, ...incoming.payload } },
    ];
  }
  if (prior.type === "UPDATE" && incoming.type === "UPDATE") {
    return [
      ...rest,
      { ...prior, payload: { ...prior.payload, ...incoming.payload } },
    ];
  }
  if (incoming.type === "DELETE") {
    return [...rest, { ...incoming, baseVersion: prior.baseVersion }];
  }
  return [...existing, incoming];
}

export function sortOperations(operations: SyncOperation[]): SyncOperation[] {
  return [...operations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Exponential backoff with a ceiling, in milliseconds. */
export function retryDelayMs(attempts: number): number {
  const base = 2000;
  return Math.min(base * 2 ** Math.max(0, attempts), 5 * 60 * 1000);
}

export function isConflict(
  baseVersion: number | null,
  serverVersion: number | null,
): boolean {
  if (baseVersion === null || serverVersion === null) return false;
  return serverVersion !== baseVersion;
}
