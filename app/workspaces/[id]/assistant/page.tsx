import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import {
  AssistantBoard,
  type ProposalRow,
} from "@/components/ai/assistant-board";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceAssistantPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/assistant`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name,owner_id")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as {
    id: string;
    name: string;
    owner_id: string;
  } | null;
  if (!workspace) notFound();

  const [{ data: proposalData, error }, adminCheck] = await Promise.all([
    supabase
      .from("ai_action_proposals")
      .select(
        "id,action_type,title,payload,risk_level,status,requested_by,created_at,expires_at",
      )
      .eq("workspace_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.rpc("has_workspace_permission", {
      target_workspace: id,
      target_resource: "workspace",
      target_action: "ADMIN",
    }),
  ]);

  const canDecide = workspace.owner_id === user.id || adminCheck.data === true;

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
          AI Assistant
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 760 }}>
          Permission-aware help inside <strong>{workspace.name}</strong>. The
          assistant only sees what your role allows, proposes actions instead
          of executing them, and sensitive actions always wait for a recorded
          human approval.
        </p>

        {error ? (
          <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>
            Could not load the approval queue. If this is a new environment,
            apply the Supabase migrations (including 0008_ai_gateway) first,
            then reload.
          </p>
        ) : (
          <AssistantBoard
            workspaceId={id}
            currentUserId={user.id}
            initialProposals={(proposalData ?? []) as ProposalRow[]}
            canDecide={canDecide}
          />
        )}
      </section>
    </main>
  );
}
