import { describe, expect, it } from "vitest";
import {
  coalesceOperations,
  isConflict,
  retryDelayMs,
  sortOperations,
  type SyncOperation,
} from "./outbox";

function op(partial: Partial<SyncOperation>): SyncOperation {
  return {
    id: partial.id ?? "op-1",
    userId: "user-1",
    workspaceId: "ws-1",
    table: "tasks",
    type: "CREATE",
    entityId: "task-1",
    payload: { title: "First" },
    baseVersion: null,
    status: "PENDING",
    attempts: 0,
    createdAt: "2026-12-25T08:00:00.000Z",
    lastError: null,
    ...partial,
  };
}

describe("coalesceOperations", () => {
  it("merges CREATE then UPDATE into one CREATE", () => {
    const result = coalesceOperations(
      [op({})],
      op({ id: "op-2", type: "UPDATE", payload: { status: "DONE" }, baseVersion: 1 }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("CREATE");
    expect(result[0].payload).toEqual({ title: "First", status: "DONE" });
  });

  it("cancels CREATE then DELETE entirely", () => {
    const result = coalesceOperations(
      [op({})],
      op({ id: "op-2", type: "DELETE", payload: { deleted_at: "now" } }),
    );
    expect(result).toHaveLength(0);
  });

  it("merges UPDATEs keeping the original base version", () => {
    const result = coalesceOperations(
      [op({ type: "UPDATE", payload: { title: "A" }, baseVersion: 3 })],
      op({ id: "op-2", type: "UPDATE", payload: { status: "DONE" }, baseVersion: 4 }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].baseVersion).toBe(3);
    expect(result[0].payload).toEqual({ title: "A", status: "DONE" });
  });

  it("turns UPDATE then DELETE into one DELETE", () => {
    const result = coalesceOperations(
      [op({ type: "UPDATE", baseVersion: 3 })],
      op({ id: "op-2", type: "DELETE", payload: { deleted_at: "now" }, baseVersion: 4 }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("DELETE");
    expect(result[0].baseVersion).toBe(3);
  });

  it("never merges away a conflicted operation", () => {
    const result = coalesceOperations(
      [op({ status: "CONFLICT", type: "UPDATE", baseVersion: 3 })],
      op({ id: "op-2", type: "UPDATE", payload: { status: "DONE" }, baseVersion: 4 }),
    );
    expect(result).toHaveLength(2);
  });

  it("keeps operations for other entities and users separate", () => {
    const result = coalesceOperations(
      [op({})],
      op({ id: "op-2", entityId: "task-2" }),
    );
    expect(result).toHaveLength(2);
  });
});

describe("sync helpers", () => {
  it("sorts oldest first", () => {
    const sorted = sortOperations([
      op({ id: "b", createdAt: "2026-12-25T09:00:00.000Z" }),
      op({ id: "a", createdAt: "2026-12-25T08:00:00.000Z" }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("backs off exponentially with a five minute ceiling", () => {
    expect(retryDelayMs(0)).toBe(2000);
    expect(retryDelayMs(3)).toBe(16000);
    expect(retryDelayMs(30)).toBe(300000);
  });

  it("detects version conflicts", () => {
    expect(isConflict(3, 4)).toBe(true);
    expect(isConflict(3, 3)).toBe(false);
    expect(isConflict(null, 4)).toBe(false);
  });
});
