import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { ProjectBoard, type ProjectRow } from "@/components/projects/project-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceProjectsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!hasSupabaseConfig()) redirect("/dashboard");

  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/workspaces/${id}/projects`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name,slug")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string; slug: string } | null;
  if (!workspace) notFound();

  const { data: projectData, error: projectError } = await supabase
    .from("projects")
    .select("id,name,description,status,priority,start_date,target_date,owner_id,created_at,version")
    .eq("workspace_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  return (
    <main style={{ minHeight: "100vh", padding: "48px 24px" }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <Link href={`/workspaces/${id}`} style={{ color: "var(--accent)", fontWeight: 700 }}>
            ← {workspace.name}
          </Link>
          <SignOutButton />
        </div>
        <h1 style={{ fontSize: "clamp(2.2rem, 6vw, 3.6rem)", lineHeight: 1, margin: "28px 0 10px" }}>
          Projects
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Projects live inside <strong>{workspace.name}</strong> only, follow
          your role permissions, and every change is audit-logged.
        </p>

        {projectError ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load projects. If this is a new environment, apply the
            Supabase migrations first, then reload.
          </p>
        ) : (
          <ProjectBoard
            workspaceId={id}
            currentUserId={user.id}
            initialProjects={(projectData ?? []) as ProjectRow[]}
          />
        )}
      </section>
    </main>
  );
}
