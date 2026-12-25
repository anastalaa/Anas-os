import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { SyncStatus } from "@/components/offline/sync-status";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Workspace = {
  id: string;
  name: string;
  slug: string;
  type: string;
  description: string | null;
  owner_id: string;
  created_at: string;
};

type Member = {
  user_id: string;
  status: string;
  roles: { name: string } | null;
};

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!hasSupabaseConfig()) {
    redirect("/dashboard");
  }

  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/workspaces/${id}`);
  }

  // RLS decides visibility: a workspace the user cannot access looks exactly
  // like one that does not exist.
  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name,slug,type,description,owner_id,created_at")
    .eq("id", id)
    .maybeSingle();

  const workspace = workspaceData as Workspace | null;
  if (!workspace) {
    notFound();
  }

  const { data: memberData } = await supabase
    .from("workspace_members")
    .select("user_id,status,roles(name)")
    .eq("workspace_id", id)
    .order("joined_at", { ascending: true });

  const members = (memberData ?? []) as unknown as Member[];
  const isOwner = workspace.owner_id === user.id;

  return (
    <main style={{ minHeight: "100vh", padding: "48px 24px" }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <Link href="/dashboard" style={{ color: "var(--accent)", fontWeight: 700 }}>
            ← Command Center
          </Link>
          <SignOutButton />
        </div>

        <SyncStatus />

        <p style={{ color: "var(--accent)", letterSpacing: "0.12em", fontSize: 12, fontWeight: 700, marginTop: 36 }}>
          {workspace.type} WORKSPACE · /{workspace.slug}
        </p>
        <h1 style={{ fontSize: "clamp(2.2rem, 6vw, 4rem)", lineHeight: 1, margin: "14px 0" }}>
          {workspace.name}
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          {workspace.description ??
            "Private workspace. Modules open here as they are built, each scoped to this workspace and your role in it."}
        </p>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          Your access: <strong style={{ color: "inherit" }}>{isOwner ? "OWNER" : "Member"}</strong>
          {" · "}
          {members.length} member{members.length === 1 ? "" : "s"}
        </p>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginTop: 40, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 22, margin: 0 }}>Members</h2>
          <Link
            href={`/workspaces/${id}/members`}
            style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", fontWeight: 600 }}
          >
            Manage members & invitations
          </Link>
        </div>
        <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
          {members.map((member) => (
            <article
              key={member.user_id}
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 14,
                padding: "14px 18px",
                display: "flex",
                justifyContent: "space-between",
                gap: 16,
                flexWrap: "wrap",
              }}
            >
              <span>{member.user_id === user.id ? "You" : member.user_id}</span>
              <span style={{ color: "var(--muted)" }}>
                {member.roles?.name ?? "—"} · {member.status}
              </span>
            </article>
          ))}
        </div>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, marginTop: 16 }}>
          Invitations are invite-only links that expire in 7 days and work
          only for the exact email invited. Manage them from Members &
          invitations.
        </p>

        <h2 style={{ fontSize: 22, marginTop: 40 }}>Modules</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 14 }}>
          {[
            { title: "Tasks", description: "Create, assign, complete — scoped to this workspace", href: `/workspaces/${id}/tasks` },
            { title: "Projects", description: "Plan and track projects in this workspace", href: `/workspaces/${id}/projects` },
            { title: "Notes", description: "Private notes with accent-insensitive search", href: `/workspaces/${id}/notes` },
            { title: "Documents", description: "Versioned files in private storage, signed downloads", href: `/workspaces/${id}/documents` },
            { title: "Culinary", description: "Fiches techniques with deterministic ingredient costing", href: `/workspaces/${id}/culinary` },
            { title: "AI Assistant", description: "Proposes actions, waits for your approval, never exceeds your role", href: `/workspaces/${id}/assistant` },
            { title: "Sync", description: "Offline cache and queued changes", href: null },
          ].map((module) => {
            const card = (
              <>
                <strong>{module.title}</strong>
                <p style={{ color: "var(--muted)", lineHeight: 1.5, marginBottom: 0 }}>{module.description}</p>
              </>
            );
            const style = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 22, display: "block" } as const;
            return module.href ? (
              <Link key={module.title} href={module.href} style={style}>{card}</Link>
            ) : (
              <article key={module.title} style={style}>{card}</article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
