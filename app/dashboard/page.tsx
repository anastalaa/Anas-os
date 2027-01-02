"use client";

import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch, clearToken, getToken } from "@/lib/api/client";

type Workspace = { id: string; name: string; type: string; role: string };

export default function DashboardPage() {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login?next=/dashboard");
      return;
    }
    apiFetch<{ workspaces: Workspace[] }>("/workspaces")
      .then((data) => setWorkspaces(data.workspaces))
      .catch((caught) => {
        if (caught instanceof ApiError && caught.status === 401) {
          router.replace("/login?next=/dashboard");
        } else {
          setError(caught instanceof Error ? caught.message : "Could not load workspaces.");
        }
      });
  }, [router]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ workspace: Workspace }>("/workspaces", {
        method: "POST",
        body: { name, type: "COMPANY" },
      });
      setWorkspaces((current) => [...(current ?? []), data.workspace]);
      setName("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the workspace.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await apiFetch("/auth/logout", { method: "POST", body: {} });
    } catch {
      /* token cleared locally regardless */
    }
    clearToken();
    router.replace("/login");
  }

  return (
    <main className="shell">
      <section className="shell-inner">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <p className="eyebrow">Operavia · Command</p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontWeight: 700 }}
          >
            Sign out
          </button>
        </div>
        <h1 className="display-serif" style={{ fontSize: "clamp(2.6rem, 7vw, 4.2rem)", lineHeight: 1.02, margin: "24px 0 12px" }}>
          Vos entreprises
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Chaque département, sous contrôle. Choisissez une entreprise pour
          ouvrir son inventaire, ses tâches et ses rapports.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>{error}</p>
        ) : null}

        {workspaces === null && !error ? (
          <p style={{ color: "var(--muted)" }}>Chargement…</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginTop: 24 }}>
            {(workspaces ?? []).map((workspace) => (
              <Link
                key={workspace.id}
                href={`/workspaces/${workspace.id}/inventory`}
                className="glass"
                style={{ padding: 24, display: "block" }}
              >
                <strong>{workspace.name}</strong>
                <p style={{ color: "var(--muted)", lineHeight: 1.5, marginBottom: 0 }}>
                  {workspace.type} · {workspace.role}
                </p>
              </Link>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="glass" style={{ padding: 24, marginTop: 28, display: "grid", gap: 12, maxWidth: 520 }}>
          <strong>Nouvelle entreprise</strong>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nom de l'entreprise"
            style={{
              padding: "12px 14px", borderRadius: 12,
              border: "1px solid var(--border, rgba(255,255,255,0.18))",
              background: "rgba(255,255,255,0.06)", color: "inherit",
            }}
          />
          <button className="btn-gold" disabled={busy || name.trim().length < 2} type="submit">
            Créer l'entreprise
          </button>
        </form>
      </section>
    </main>
  );
}
