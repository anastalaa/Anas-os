import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { listOutbox, removeOperation, saveOperation, setMeta } from "./db";
import { isSyncTable, type SyncOperation } from "./outbox";

export type SyncResult = {
  synced: number;
  conflicts: number;
  failed: number;
  remaining: number;
};

/**
 * Replay queued operations in order. The server re-checks membership and
 * permissions through RLS on every operation — being offline never grants
 * authority. Updates carry the version they were based on; if the server
 * row moved meanwhile, the operation is parked as CONFLICT for the user to
 * resolve instead of silently overwriting someone else's change.
 */
export async function processOutbox(userId: string): Promise<SyncResult> {
  const result: SyncResult = { synced: 0, conflicts: 0, failed: 0, remaining: 0 };
  const supabase = createSupabaseBrowserClient();
  if (!supabase || (typeof navigator !== "undefined" && !navigator.onLine)) {
    result.remaining = (await listOutbox(userId)).filter(
      (op) => op.status === "PENDING",
    ).length;
    return result;
  }

  const queue = (await listOutbox(userId)).filter((op) => op.status === "PENDING");

  for (const operation of queue) {
    const outcome = await applyOperation(supabase, operation);
    if (outcome === "synced") {
      await removeOperation(operation.id);
      result.synced += 1;
    } else if (outcome === "conflict") {
      await saveOperation({
        ...operation,
        status: "CONFLICT",
        attempts: operation.attempts + 1,
        lastError:
          "This record changed on the server while you were offline. Review it before re-applying.",
      });
      result.conflicts += 1;
    } else {
      await saveOperation({
        ...operation,
        attempts: operation.attempts + 1,
        lastError: "Sync failed. It will retry when you are back online.",
      });
      result.failed += 1;
      // Stop at the first failure: later operations may depend on this one,
      // and hammering a failing connection helps nobody.
      break;
    }
  }

  result.remaining = (await listOutbox(userId)).filter(
    (op) => op.status === "PENDING",
  ).length;
  await setMeta(`lastSync:${userId}`, new Date().toISOString());
  return result;
}

async function applyOperation(
  supabase: NonNullable<ReturnType<typeof createSupabaseBrowserClient>>,
  operation: SyncOperation,
): Promise<"synced" | "conflict" | "failed"> {
  if (!isSyncTable(operation.table)) return "failed";

  try {
    if (operation.type === "CREATE") {
      const { error } = await supabase.from(operation.table).insert(operation.payload);
      if (!error) return "synced";
      // Already there (a previous attempt actually landed): treat as synced.
      if (error.code === "23505") return "synced";
      return "failed";
    }

    let query = supabase
      .from(operation.table)
      .update(operation.payload)
      .eq("id", operation.entityId)
      .eq("workspace_id", operation.workspaceId);
    if (operation.baseVersion !== null) {
      query = query.eq("version", operation.baseVersion);
    }
    const { data, error } = await query.select("id,version");
    if (error) return "failed";
    if (!data || data.length === 0) {
      // Either the row changed version (conflict), was deleted, or RLS no
      // longer allows the edit. All three need a human look, not a retry.
      return "conflict";
    }
    return "synced";
  } catch {
    return "failed";
  }
}
