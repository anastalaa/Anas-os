import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { TaskBoard, type MemberOption, type TaskRow } from "@/components/tasks/task-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceTasksPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/tasks`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name,slug")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string; slug: string } | null;
  if (!workspace) notFound();

  const [{ data: taskData, error: taskError }, { data: memberData }] =
    await Promise.all([
      supabase
        .from("tasks")
        .select("id,title,description,status,priority,due_at,assigned_to,created_at,version")
        .eq("workspace_id", id)
        .is("deleted_at", null)
        .order("due_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("workspace_members")
        .select("user_id")
        .eq("workspace_id", id)
        .eq("status", "ACTIVE"),
    ]);

  const memberIds = ((memberData ?? []) as { user_id: string }[]).map(
    (member) => member.user_id,
  );
  const { data: profileData } = memberIds.length
    ? await supabase.from("profiles").select("id,display_name").in("id", memberIds)
    : { data: [] };
  const displayNames = new Map(
    ((profileData ?? []) as { id: string; display_name: string | null }[]).map(
      (profile) => [profile.id, profile.display_name],
    ),
  );
  const members: MemberOption[] = memberIds.map((userId) => ({
    userId,
    label:
      userId === user.id
        ? "You"
        : displayNames.get(userId) ?? `Member ${userId.slice(0, 8)}`,
  }));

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
          Tasks
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Tasks live inside <strong>{workspace.name}</strong> only. Creating,
          editing, and deleting follow your role in this workspace, enforced
          by row-level security — and every change is audit-logged.
        </p>

        {taskError ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load tasks. If this is a new environment, apply the
            Supabase migrations first, then reload.
          </p>
        ) : (
          <TaskBoard
            workspaceId={id}
            currentUserId={user.id}
            initialTasks={(taskData ?? []) as TaskRow[]}
            members={members}
          />
        )}
      </section>
    </main>
  );
}
