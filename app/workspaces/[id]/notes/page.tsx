import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { NoteBoard, type NoteRow } from "@/components/notes/note-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceNotesPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/notes`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as { id: string; name: string } | null;
  if (!workspace) notFound();

  const { data: noteData, error } = await supabase
    .from("notes")
    .select("id,title,plain_text,note_type,owner_id,updated_at,version")
    .eq("workspace_id", id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);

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
          Notes
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Private knowledge inside <strong>{workspace.name}</strong>, scoped by
          your role. Search ignores accents, so “cafe” finds “café”.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load notes. If this is a new environment, apply the
            Supabase migrations first, then reload.
          </p>
        ) : (
          <NoteBoard
            workspaceId={id}
            currentUserId={user.id}
            initialNotes={(noteData ?? []) as NoteRow[]}
          />
        )}
      </section>
    </main>
  );
}
