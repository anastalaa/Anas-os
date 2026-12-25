"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { getMeta, listOutbox } from "@/lib/offline/db";
import { processOutbox } from "@/lib/offline/sync-engine";

type Status = {
  online: boolean;
  pending: number;
  conflicts: number;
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
  );
}
