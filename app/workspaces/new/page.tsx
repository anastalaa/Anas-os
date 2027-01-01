"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  WORKSPACE_TYPES,
  slugifyWorkspaceName,
  validateWorkspaceInput,
} from "@/lib/workspaces/workspace";

const TYPE_LABELS: Record<(typeof WORKSPACE_TYPES)[number], string> = {
  PERSONAL: "Personal — only you by default",
  FAMILY: "Family — selected family members",
  PROFESSIONAL: "Professional — work and career",
  PROJECT: "Project — one focused project",
  SHARED: "Shared — invited collaborators",
};

export default function NewWorkspacePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [type, setType] = useState<string>("PERSONAL");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);

    const validation = validateWorkspaceInput({ name, slug, type, description });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setErrors(["Supabase is not configured for this environment."]);
      return;
    }

    setLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/login?next=/workspaces/new");
        return;
      }

      // Generate the id client-side and insert without RETURNING: the owner
      // membership row is created by a database trigger after insert, so a
      // RETURNING select could race the membership-based RLS policy.
      const id = crypto.randomUUID();
      const { error } = await supabase.from("workspaces").insert({
        id,
        name: validation.value.name,
        slug: validation.value.slug,
        type: validation.value.type,
        description: validation.value.description || null,
        owner_id: user.id,
      });

      if (error) {
        setErrors([
          error.code === "23505"
            ? "That slug is already taken. Choose another one."
            : "Could not create the workspace. Check that the database migrations have been applied, then try again.",
        ]);
        return;
      }

      router.replace(`/workspaces/${id}`);
      router.refresh();
    } catch {
      setErrors(["Could not create the workspace. Try again."]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ width: "100%", maxWidth: 520, padding: 36 }}>
        <p className="eyebrow">Operavia · Private · Invite-only</p>
        <h1 className="display-serif" style={{ margin: "16px 0 10px", fontSize: 40, lineHeight: 1.05 }}>Create workspace</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.5 }}>
          A workspace is a private boundary for data and permissions. You will
          be its owner; nobody else gets access until you invite them.
        </p>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 16, marginTop: 24 }}>
          <label style={{ display: "grid", gap: 8 }}>
            <span>Name</span>
            <input
              required
              value={name}
              maxLength={80}
              placeholder="Personal"
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) {
                  setSlug(slugifyWorkspaceName(event.target.value));
                }
              }}
              style={inputStyle}
            />
          </label>

          <label style={{ display: "grid", gap: 8 }}>
            <span>Slug</span>
            <input
              required
              value={slug}
              maxLength={63}
              placeholder="personal"
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value);
              }}
              style={inputStyle}
            />
          </label>

          <label style={{ display: "grid", gap: 8 }}>
            <span>Type</span>
            <select
              value={type}
              onChange={(event) => setType(event.target.value)}
              style={inputStyle}
            >
              {WORKSPACE_TYPES.map((workspaceType) => (
                <option key={workspaceType} value={workspaceType}>
                  {TYPE_LABELS[workspaceType]}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "grid", gap: 8 }}>
            <span>Description (optional)</span>
            <textarea
              value={description}
              maxLength={500}
              rows={3}
              onChange={(event) => setDescription(event.target.value)}
              style={{ ...inputStyle, resize: "vertical" }}
            />
          </label>

          {errors.length > 0 ? (
            <div role="alert" style={{ color: "var(--danger, #f97066)" }}>
              {errors.map((error) => (
                <p key={error} style={{ margin: "4px 0" }}>{error}</p>
              ))}
            </div>
          ) : null}

          <button disabled={loading} type="submit" style={buttonStyle}>
            {loading ? "Creating…" : "Create workspace"}
          </button>
          <Link href="/dashboard" style={{ color: "var(--muted)", textAlign: "center" }}>
            Back to dashboard
          </Link>
        </form>
      </section>
    </main>
  );
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid var(--border)",
  borderRadius: 14,
  padding: "13px 15px",
  background: "rgba(10, 15, 22, 0.55)",
  color: "inherit",
};

const buttonStyle = {
  border: "1px solid rgba(255, 236, 196, 0.65)",
  borderRadius: 999,
  padding: "13px 20px",
  fontWeight: 700,
  cursor: "pointer",
  background: "linear-gradient(160deg, #f8d89c, #c68e46)",
  boxShadow: "0 14px 34px rgba(198, 142, 70, 0.34), inset 0 1px 0 rgba(255,255,255,0.75)",
  color: "var(--accent-foreground, #14100a)",
};
