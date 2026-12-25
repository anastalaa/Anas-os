import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import {
  MemberManager,
  type InvitationRow,
  type MemberRow,
  type RoleOption,
} from "@/components/members/member-manager";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Workspace = { id: string; name: string; slug: string; owner_id: string };
type RawMember = {
  user_id: string;
  status: string;
  roles: { name: string } | null;
};
type RawInvitation = {
  id: string;
  email: string;
  status: string;
  expires_at: string;
  roles: { name: string } | null;
};

export default async function WorkspaceMembersPage({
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
  if (!user) redirect(`/login?next=/workspaces/${id}/members`);

  const { data: workspaceData } = await supabase
    .from("workspaces")
    .select("id,name,slug,owner_id")
    .eq("id", id)
    .maybeSingle();
  const workspace = workspaceData as Workspace | null;
  if (!workspace) notFound();

  const isOwner = workspace.owner_id === user.id;

  const [{ data: memberData }, { data: roleData }, shareCheck, adminCheck] =
    await Promise.all([
      supabase
        .from("workspace_members")
        .select("user_id,status,roles(name)")
        .eq("workspace_id", id)
        .order("joined_at", { ascending: true }),
      supabase.from("roles").select("id,name").order("name"),
      supabase.rpc("has_workspace_permission", {
        target_workspace: id,
        target_resource: "workspace",
        target_action: "SHARE",
      }),
      supabase.rpc("has_workspace_permission", {
        target_workspace: id,
        target_resource: "workspace",
        target_action: "ADMIN",
      }),
    ]);

  const canManage = isOwner || shareCheck.data === true || adminCheck.data === true;
  const rawMembers = (memberData ?? []) as unknown as RawMember[];
  const memberIds = rawMembers.map((member) => member.user_id);
  const { data: profileData } = memberIds.length
    ? await supabase.from("profiles").select("id,display_name").in("id", memberIds)
    : { data: [] };
  const displayNames = new Map(
    ((profileData ?? []) as { id: string; display_name: string | null }[]).map(
      (profile) => [profile.id, profile.display_name],
    ),
  );

  const members: MemberRow[] = rawMembers.map((member) => ({
    userId: member.user_id,
    label:
      member.user_id === user.id
        ? "You"
        : displayNames.get(member.user_id) ?? `Member ${member.user_id.slice(0, 8)}`,
    roleName: member.roles?.name ?? "—",
    status: member.status,
  }));

  let invitations: InvitationRow[] = [];
  if (canManage) {
    const { data: invitationData } = await supabase
      .from("workspace_invitations")
      .select("id,email,status,expires_at,roles(name)")
      .eq("workspace_id", id)
      .eq("status", "PENDING")
      .order("created_at", { ascending: false });
    invitations = ((invitationData ?? []) as unknown as RawInvitation[]).map(
      (invitation) => ({
        id: invitation.id,
        email: invitation.email,
        roleName: invitation.roles?.name ?? "—",
        status: invitation.status,
        expiresAt: invitation.expires_at,
      }),
    );
  }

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
          Members & invitations
        </h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6, maxWidth: 720 }}>
          Access to <strong>{workspace.name}</strong> is invite-only. Roles
          decide what each person can view, create, edit, share, or delete —
          enforced by the database, not just this page. OWNER is never
          granted by invitation, and only the owner can grant ADMIN.
        </p>

        <MemberManager
          workspaceId={id}
          currentUserId={user.id}
          ownerId={workspace.owner_id}
          isOwner={isOwner}
          canManage={canManage}
          initialMembers={members}
          roles={(roleData ?? []) as RoleOption[]}
          initialInvitations={invitations}
        />
      </section>
    </main>
  );
}
