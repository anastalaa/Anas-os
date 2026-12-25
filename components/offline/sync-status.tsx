"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { getMeta, listOutbox, removeOperation, saveOperation } from "@/lib/offline/db";
import {
  describeOperation,
  rebaseForKeepMine,
  visibleChanges,
} from "@/lib/offline/conflict";
import type { SyncOperation } from "@/lib/offline/outbox";
import { processOutbox } from "@/lib/offline/sync-engine";

type Status = {
  online: boolean;
  pending: number;
  conflicts: number;
  conflictOps: SyncOperation[];
  resolvingId: string | null;
  lastSync: string | null;
  syncing: boolean;
  message: string | null;
};

export function SyncStatus() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({
    online: true,
    pending: 0,
    conflicts: 0,
    conflictOps: [],
    resolvingId: null,
    lastSync: null,
    syncing: false,
    message: null,
  });

  const refresh = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    try {
      const operations = await listOutbox(user.id);
      const lastSync = await getMeta<string>(`lastSync:${user.id}`);
      setStatus((current) => ({
        ...current,
        online: navigator.onLine,
        pending: operations.filter((op) => op.status === "PENDING").length,
        conflicts: operations.filter((op) => op.status === "CONFLICT").length,
        conflictOps: operations.filter((op) => op.status === "CONFLICT"),
        lastSync,
      }));
    } catch {
      // IndexedDB unavailable (private mode etc.): sync UI stays quiet.
    }
  }, []);

  const syncNow = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    setStatus((current) => ({ ...current, syncing: true, message: null }));
    try {
      const result = await processOutbox(user.id);
      setStatus((current) => ({
        ...current,
        syncing: false,
        message:
          result.synced > 0
            ? `Synced ${result.synced} change${result.synced === 1 ? "" : "s"}.`
            : result.conflicts > 0
              ? "Some changes conflict with newer server data and need review."
              : result.failed > 0
                ? "Sync could not finish. Queued changes are kept on this device."
                : null,
      }));
      if (result.synced > 0) router.refresh();
    } catch {
      setStatus((current) => ({ ...current, syncing: false }));
    }
    await refresh();
  }, [refresh, router]);

  const keepMine = useCallback(
    async (operation: SyncOperation) => {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) return;
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setStatus((current) => ({ ...current, resolvingId: operation.id, message: null }));
      try {
        const { data } = await supabase
          .from(operation.table)
          .select("version,deleted_at")
          .eq("id", operation.entityId)
          .eq("workspace_id", operation.workspaceId)
          .maybeSingle();
        const rebased = rebaseForKeepMine(
          operation,
          data && !data.deleted_at ? (data.version as number) : null,
        );
        if (!rebased) {
          setStatus((current) => ({
            ...current,
            resolvingId: null,
            message:
              "That record no longer exists on the server (or was deleted there), so your queued change cannot be re-applied. Discard it to clear the conflict.",
          }));
          return;
        }
        await saveOperation(rebased);
        const result = await processOutbox(user.id);
        setStatus((current) => ({
          ...current,
          resolvingId: null,
          message:
            result.synced > 0
              ? "Your change was applied on top of the current server version."
              : "Re-queued, but sync has not completed yet. It stays in the outbox.",
        }));
        if (result.synced > 0) router.refresh();
      } catch {
        setStatus((current) => ({
          ...current,
          resolvingId: null,
          message: "Could not resolve that conflict right now. It is kept in the outbox.",
        }));
      }
      await refresh();
    },
    [refresh, router],
  );

  const discardMine = useCallback(
    async (operation: SyncOperation) => {
      if (
        !window.confirm(
          `Discard your queued change (${describeOperation(operation)})? The server version stays as it is.`,
        )
      ) {
        return;
      }
      setStatus((current) => ({ ...current, resolvingId: operation.id, message: null }));
      try {
        await removeOperation(operation.id);
        setStatus((current) => ({
          ...current,
          resolvingId: null,
          message: "Queued change discarded. The server version was kept.",
        }));
        router.refresh();
      } catch {
        setStatus((current) => ({ ...current, resolvingId: null }));
      }
      await refresh();
    },
    [refresh, router],
  );

  useEffect(() => {
    void refresh();
    const handleOnline = () => {
      setStatus((current) => ({ ...current, online: true }));
      void syncNow();
    };
    const handleOffline = () =>
      setStatus((current) => ({ ...current, online: false }));
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refresh, syncNow]);

  const label = !status.online
    ? "Offline — changes queue on this device"
    : status.conflicts > 0
      ? `${status.conflicts} sync conflict${status.conflicts === 1 ? "" : "s"} to review`
      : status.pending > 0
        ? `${status.pending} change${status.pending === 1 ? "" : "s"} waiting to sync`
        : "Online · synced";

  return (
    <>
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        flexWrap: "wrap",
        border: "1px solid var(--border)",
        borderRadius: 14,
        padding: "12px 16px",
        background: "var(--surface)",
        marginTop: 24,
      }}
      role="status"
    >
      <span
        aria-hidden
        style={{
          width: 10,
          height: 10,
          borderRadius: 999,
          background: !status.online
            ? "var(--danger, #f97066)"
            : status.conflicts > 0 || status.pending > 0
              ? "var(--accent)"
              : "#32d583",
          display: "inline-block",
        }}
      />
      <span style={{ fontWeight: 600 }}>{label}</span>
      {status.lastSync ? (
        <span style={{ color: "var(--muted)", fontSize: 13 }}>
          Last sync {status.lastSync.slice(0, 16).replace("T", " ")} UTC
        </span>
      ) : null}
      {status.message ? (
        <span style={{ color: "var(--muted)", fontSize: 13 }}>{status.message}</span>
      ) : null}
      {status.online && status.pending > 0 ? (
        <button
          type="button"
          disabled={status.syncing}
          onClick={() => void syncNow()}
          style={{
            marginLeft: "auto",
            border: "1px solid var(--border)",
            borderRadius: 10,
            padding: "8px 14px",
            background: "transparent",
            color: "inherit",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          {status.syncing ? "Syncing…" : "Sync now"}
        </button>
      ) : null}
    </div>

    {status.conflictOps.length > 0 ? (
      <div
        style={{
          border: "1px solid var(--accent)",
          borderRadius: 14,
          padding: "16px 18px",
          background: "var(--surface)",
          marginTop: 12,
          display: "grid",
          gap: 14,
        }}
        role="alert"
      >
        <strong>Sync conflicts to review</strong>
        <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>
          These changes were made offline, and the record changed on the server
          meanwhile. Nothing was overwritten. Keep your change to apply it on
          top of the current server version, or discard it to keep the server
          version.
        </p>
        {status.conflictOps.map((operation) => (
          <div
            key={operation.id}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 12,
              padding: 14,
              display: "grid",
              gap: 8,
            }}
          >
            <strong>{describeOperation(operation)}</strong>
            <span style={{ color: "var(--muted)", fontSize: 13 }}>
              Queued {operation.createdAt.slice(0, 16).replace("T", " ")} UTC · based on
              version {operation.baseVersion ?? "—"}
            </span>
            {visibleChanges(operation).map((change) => (
              <span key={change.field} style={{ fontSize: 14 }}>
                <span style={{ color: "var(--muted)" }}>{change.field}: </span>
                {change.value}
              </span>
            ))}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
              <button
                type="button"
                disabled={!status.online || status.resolvingId === operation.id}
                onClick={() => void keepMine(operation)}
                style={{
                  border: 0,
                  borderRadius: 10,
                  padding: "10px 14px",
                  background: "var(--accent)",
                  color: "var(--accent-foreground, #14100a)",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                {status.resolvingId === operation.id ? "Working…" : "Keep my change"}
              </button>
              <button
                type="button"
                disabled={status.resolvingId === operation.id}
                onClick={() => void discardMine(operation)}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "10px 14px",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                Discard mine
              </button>
            </div>
          </div>
        ))}
      </div>
    ) : null}
    </>
  );
}
