import { describe, expect, it } from "vitest";
import {
  describeOperation,
  rebaseForKeepMine,
  visibleChanges,
} from "./conflict";
import type { SyncOperation } from "./outbox";

function op(partial: Partial<SyncOperation>): SyncOperation {
  return {
    id: "op-1",
    userId: "user-1",
    workspaceId: "ws-1",
    table: "tasks",
    type: "UPDATE",
    entityId: "12345678-1234-1234-1234-123456789abc",
    payload: { status: "DONE", updated_by: "user-1" },
    baseVersion: 3,
    status: "CONFLICT",
    attempts: 1,
    createdAt: "2026-12-25T08:00:00.000Z",
    lastError: "conflict",
    ...partial,
  };
}

describe("describeOperation", () => {
  it("names the record when the payload carries a title", () => {
    expect(
      describeOperation(op({ payload: { title: "Mise en place", status: "DONE" } })),
    ).toBe("Task update: Mise en place");
  });

  it("falls back to a short id for status-only updates", () => {
    expect(describeOperation(op({}))).toBe("Task update: 12345678");
  });

  it("uses project names and delete verbs", () => {
    expect(
      describeOperation(
        op({ table: "projects", type: "DELETE", payload: { name: "Menu", deleted_at: "x" } }),
      ),
    ).toBe("Project delete: Menu");
  });
});

describe("visibleChanges", () => {
  it("hides identity fields and truncates long values", () => {
    const changes = visibleChanges(
      op({
        table: "notes",
        payload: {
          title: "Ideas",
          plain_text: "x".repeat(200),
          content: { type: "plain", text: "x" },
          workspace_id: "ws-1",
          updated_by: "user-1",
        },
      }),
    );
    expect(changes.map((c) => c.field)).toEqual(["title", "plain_text"]);
    expect(changes[1].value.length).toBeLessThanOrEqual(91);
  });
});

describe("rebaseForKeepMine", () => {
  it("re-bases onto the server version and re-queues", () => {
    const rebased = rebaseForKeepMine(op({}), 7);
    expect(rebased?.status).toBe("PENDING");
    expect(rebased?.baseVersion).toBe(7);
    expect(rebased?.attempts).toBe(0);
    expect(rebased?.payload).toEqual({ status: "DONE", updated_by: "user-1" });
  });

  it("refuses when the server row is gone", () => {
    expect(rebaseForKeepMine(op({}), null)).toBeNull();
  });
});
