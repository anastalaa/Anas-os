import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { SyncStatus } from "@/components/offline/sync-status";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type WorkspaceSummary = {
  id: string;
  name: string;
  slug: string;
  type: string;
  description: string | null;
  created_at: string;
};

export default async function DashboardPage() {
  if (!hasSupabaseConfig()) {
    return <ConfigurationRequired />;
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard");
  }

  const { data, error } = await supabase
    .from("workspaces")
    .select("id,name,slug,type,description,created_at")
    .order("created_at", { ascending: true });

  const workspaces = (data ?? []) as WorkspaceSummary[];

  return (
    <main className="shell">
      <section className="shell-inner">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <p className="eyebrow">Operavia · PRIVATE · INVITE-ONLY</p>
          <SignOutButton />
        </div>
        <h1 className="display-serif" style={{ fontSize: "clamp(2.8rem, 8vw, 5rem)", lineHeight: 1.02, margin: "18px 0 10px" }}>
          Bonsoir.
        </h1>
        <p className="grotesk" style={{ fontSize: "clamp(1.15rem, 3vw, 1.5rem)", margin: "0 0 6px" }}>
          Voici ton systeme.
        </p>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          Authenticated as {user.email ?? "your account"}. Workspaces below are
          the ones your account can access — row-level security decides, not
          this page.
        </p>

        <SyncStatus />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginTop: 36, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 24 }}>Your workspaces</h2>
          <Link href="/workspaces/new" className="btn-gold">
            Create workspace
          </Link>
        </div>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6, marginTop: 20 }}>
            Could not load workspaces. If this is a new environment, apply the
            Supabase migrations first, then reload.
          </p>
        ) : workspaces.length === 0 ? (
          <article className="glass glass-panel" style={{ padding: 28, marginTop: 20 }}>
            <strong>No workspace yet</strong>
            <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
              Create your first workspace — personal is the usual start. You
              become its owner and can invite your team or collaborators later,
              with roles you control.
            </p>
            <Link href="/workspaces/new" style={{ color: "var(--accent)", fontWeight: 700 }}>
              Create your first workspace →
            </Link>
          </article>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginTop: 20 }}>
            {workspaces.map((workspace) => (
              <Link
                key={workspace.id}
                href={`/workspaces/${workspace.id}`}
                className="glass" style={{ padding: 24, display: "block" }}
              >
                <p style={{ color: "var(--accent)", fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", margin: "0 0 8px" }}>
                  {workspace.type}
                </p>
                <strong style={{ fontSize: 20 }}>{workspace.name}</strong>
                <p style={{ color: "var(--muted)", lineHeight: 1.5, marginBottom: 0 }}>
                  {workspace.description ?? `/${workspace.slug}`}
                </p>
              </Link>
            ))}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 40 }}>
          {[
            ["Tasks", "Permission-scoped task management — next slice"],
            ["Projects", "Project workspaces and milestones"],
            ["Notes", "Private structured knowledge capture"],
            ["Documents", "Protected document metadata and versions"],
            ["AI", "Approval-aware assistant foundation"],
            ["Sync", "Offline-first synchronization foundation"],
          ].map(([title, description]) => (
            <article key={title} className="glass" style={{ padding: 24 }}>
              <strong>{title}</strong>
              <p style={{ color: "var(--muted)", lineHeight: 1.5, marginBottom: 0 }}>{description}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

function ConfigurationRequired() {
  return (
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ maxWidth: 560, padding: 32 }}>
        <h1>Authentication configuration required</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          Configure the Supabase environment variables before using the private command center.
        </p>
      </section>
    </main>
  );
}
