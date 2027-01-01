"use client";

import { type FormEvent, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  INVITE_ROLES,
  generateInvitationToken,
  hashInvitationToken,
  validateInvitationInput,
} from "@/lib/invitations/invitation";

export type MemberRow = {
  userId: string;
  label: string;
  roleName: string;
  status: string;
};

export type RoleOption = { id: string; name: string };

export type InvitationRow = {
  id: string;
  email: string;
  roleName: string;
  status: string;
  expiresAt: string;
};

export function MemberManager({
  workspaceId,
  currentUserId,
  ownerId,
  isOwner,
  canManage,
  initialMembers,
  roles,
  initialInvitations,
}: {
  workspaceId: string;
  currentUserId: string;
  ownerId: string;
  isOwner: boolean;
  canManage: boolean;
  initialMembers: MemberRow[];
  roles: RoleOption[];
  initialInvitations: InvitationRow[];
}) {
  const [members, setMembers] = useState<MemberRow[]>(initialMembers);
  const [invitations, setInvitations] = useState<InvitationRow[]>(initialInvitations);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("MEMBER");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const roleIdByName = (name: string) => roles.find((item) => item.name === name)?.id;

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    setInviteLink(null);
    setCopied(false);

    const validation = validateInvitationInput({ email, role, inviterIsOwner: isOwner });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    const roleId = roleIdByName(validation.value.role);
    const supabase = createSupabaseBrowserClient();
    if (!supabase || !roleId) {
      setErrors(["Supabase is not configured, or roles are not seeded yet."]);
      return;
    }

    setInviting(true);
    try {
      const token = generateInvitationToken();
      const tokenHash = await hashInvitationToken(token);
      const id = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await supabase.from("workspace_invitations").insert({
        id,
        workspace_id: workspaceId,
        email: validation.value.email,
        role_id: roleId,
        token_hash: tokenHash,
        invited_by: currentUserId,
        expires_at: expiresAt,
      });
      if (error) {
        setErrors([
          error.code === "23505"
            ? "There is already a pending invitation for that email. Revoke it first to send a new link."
            : "Could not create the invitation. Your role may not allow inviting to this workspace, or migrations are not applied yet.",
        ]);
        return;
      }
      setInviteLink(`${window.location.origin}/invite/${token}`);
      setInvitations((current) => [
        {
          id,
          email: validation.value.email,
          roleName: validation.value.role,
          status: "PENDING",
          expiresAt,
        },
        ...current,
      ]);
      setEmail("");
    } finally {
      setInviting(false);
    }
  }

  async function revokeInvitation(invitation: InvitationRow) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(invitation.id);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("workspace_invitations")
        .update({ status: "REVOKED" })
        .eq("id", invitation.id)
        .eq("workspace_id", workspaceId);
      if (error) {
        setErrors(["Could not revoke that invitation."]);
        return;
      }
      setInvitations((current) => current.filter((item) => item.id !== invitation.id));
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(member: MemberRow, roleName: string) {
    const roleId = roleIdByName(roleName);
    const supabase = createSupabaseBrowserClient();
    if (!supabase || !roleId) return;
    setBusy(member.userId);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("workspace_members")
        .update({ role_id: roleId })
        .eq("workspace_id", workspaceId)
        .eq("user_id", member.userId);
      if (error) {
        setErrors([
          "Could not change that role. Only the owner can grant ADMIN, and nobody can grant OWNER.",
        ]);
        return;
      }
      setMembers((current) =>
        current.map((item) =>
          item.userId === member.userId ? { ...item, roleName } : item,
        ),
      );
    } finally {
      setBusy(null);
    }
  }

  async function removeMember(member: MemberRow) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(member.userId);
    setErrors([]);
    try {
      const { error } = await supabase
        .from("workspace_members")
        .delete()
        .eq("workspace_id", workspaceId)
        .eq("user_id", member.userId);
      if (error) {
        setErrors(["Could not remove that member."]);
        return;
      }
      setMembers((current) => current.filter((item) => item.userId !== member.userId));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 28, marginTop: 24 }}>
      {errors.length > 0 ? (
        <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
          {errors.map((error) => (
            <p key={error} style={{ margin: "4px 0" }}>{error}</p>
          ))}
        </div>
      ) : null}

      <section>
        <h2 style={{ fontSize: 22, margin: "0 0 14px" }}>Members ({members.length})</h2>
        <div style={{ display: "grid", gap: 10 }}>
          {members.map((member) => {
            const isWorkspaceOwner = member.userId === ownerId;
            const isSelf = member.userId === currentUserId;
            const editable = canManage && !isWorkspaceOwner && !isSelf;
            return (
              <article
                key={member.userId}
                className="glass"
                style={{
                  padding: "14px 18px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 16,
                  flexWrap: "wrap",
                }}
              >
                <span>
                  {member.label}
                  {isSelf ? " (you)" : ""}
                  <span style={{ color: "var(--muted)" }}> · {member.status}</span>
                </span>
                {editable ? (
                  <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <select
                      aria-label={`Role for ${member.label}`}
                      value={member.roleName}
                      disabled={busy === member.userId}
                      onChange={(event) => void changeRole(member, event.target.value)}
                      style={{ ...inputStyle, width: "auto" }}
                    >
                      {INVITE_ROLES.map((value) => (
                        <option key={value} value={value} disabled={value === "ADMIN" && !isOwner}>
                          {value}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy === member.userId}
                      onClick={() => {
                        if (window.confirm(`Remove ${member.label} from this workspace?`)) {
                          void removeMember(member);
                        }
                      }}
                      style={{ ...secondaryButtonStyle, color: "var(--danger, #f97066)" }}
                    >
                      Remove
                    </button>
                  </span>
                ) : (
                  <span style={{ color: "var(--muted)", fontWeight: 700 }}>{member.roleName}</span>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {canManage ? (
        <section
          className="glass glass-amber glass-panel" style={{ padding: 24 }}
        >
          <h2 style={{ fontSize: 22, margin: "0 0 8px" }}>Invite someone</h2>
          <p style={{ color: "var(--muted)", lineHeight: 1.6, marginTop: 0 }}>
            Operavia is invite-only: the person needs an account with exactly
            this email, created by the owner. The link works once, expires in
            7 days, and is shown only here — send it to them yourself.
          </p>
          <form onSubmit={handleInvite} style={{ display: "grid", gap: 14, marginTop: 16 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ color: "var(--muted)", fontSize: 13 }}>Email</span>
                <input
                  required
                  type="email"
                  value={email}
                  placeholder="person@example.com"
                  onChange={(event) => setEmail(event.target.value)}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ color: "var(--muted)", fontSize: 13 }}>Role</span>
                <select value={role} onChange={(event) => setRole(event.target.value)} style={inputStyle}>
                  {INVITE_ROLES.map((value) => (
                    <option key={value} value={value} disabled={value === "ADMIN" && !isOwner}>
                      {value}
                      {value === "ADMIN" && !isOwner ? " (owner only)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button disabled={inviting} type="submit" style={buttonStyle}>
              {inviting ? "Creating link…" : "Create invitation link"}
            </button>
          </form>

          {inviteLink ? (
            <div style={{ marginTop: 18, display: "grid", gap: 10 }}>
              <p style={{ margin: 0, lineHeight: 1.6 }}>
                <strong>Copy this link now.</strong> For security it cannot be
                shown again — if you lose it, revoke the invitation and create
                a new one.
              </p>
              <code
                style={{
                  background: "var(--background)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  padding: "12px 14px",
                  wordBreak: "break-all",
                  fontSize: 13,
                }}
              >
                {inviteLink}
              </code>
              <button
                type="button"
                style={secondaryButtonStyle}
                onClick={() => {
                  void navigator.clipboard.writeText(inviteLink).then(() => setCopied(true));
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          ) : null}

          {invitations.length > 0 ? (
            <div style={{ marginTop: 24, display: "grid", gap: 10 }}>
              <strong>Pending invitations</strong>
              {invitations.map((invitation) => (
                <article
                  key={invitation.id}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 14,
                    padding: "12px 16px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    {invitation.email}
                    <span style={{ color: "var(--muted)" }}>
                      {" "}· {invitation.roleName} · expires {invitation.expiresAt.slice(0, 10)}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy === invitation.id}
                    onClick={() => void revokeInvitation(invitation)}
                    style={{ ...secondaryButtonStyle, color: "var(--danger, #f97066)" }}
                  >
                    Revoke
                  </button>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          Your role can see members but cannot invite or change roles. Ask the
          workspace owner if someone needs access.
        </p>
      )}
    </div>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: "12px 14px",
  background: "rgba(10, 15, 22, 0.55)",
  color: "inherit",
};

const buttonStyle = {
  border: "1px solid rgba(255, 236, 196, 0.65)",
  borderRadius: 999,
  padding: "12px 20px",
  fontWeight: 700,
  cursor: "pointer",
  background: "linear-gradient(160deg, #f8d89c, #c68e46)",
  boxShadow: "0 14px 34px rgba(198, 142, 70, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)",
  color: "var(--accent-foreground, #14100a)",
};

const secondaryButtonStyle = {
  border: "1px solid var(--glass-border)",
  borderRadius: 999,
  padding: "10px 16px",
  background: "rgba(255, 255, 255, 0.08)",
  boxShadow: "inset 0 1px 0 var(--glass-highlight)",
  backdropFilter: "blur(16px) saturate(150%)",
  color: "inherit",
  cursor: "pointer",
  fontWeight: 600,
};
