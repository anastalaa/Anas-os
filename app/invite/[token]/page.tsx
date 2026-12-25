"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { isPlausibleInvitationToken } from "@/lib/invitations/invitation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function AcceptInvitationPage() {
  const pathname = usePathname();
  const router = useRouter();
  const token = decodeURIComponent(pathname.split("/").filter(Boolean).pop() ?? "");

  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setChecked(true);
      return;
    }
    supabase.auth.getUser().then(({ data: { user } }) => {
      setEmail(user?.email ?? null);
      setChecked(true);
    });
  }, []);

  async function handleAccept() {
    setError(null);
    if (!isPlausibleInvitationToken(token)) {
      setError("This invitation link is not valid.");
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured for this environment.");
      return;
    }

    setAccepting(true);
    try {
      const { data, error: acceptError } = await supabase.rpc(
        "accept_workspace_invitation",
        { raw_token: token },
      );
      if (acceptError || !data) {
        setError(
          "This invitation is invalid, expired, revoked, or was sent to a different email. Sign in with the invited email, or ask for a new link.",
        );
        return;
      }
      router.replace(`/workspaces/${data as string}`);
      router.refresh();
    } catch {
      setError("Could not accept the invitation. Try again.");
    } finally {
      setAccepting(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <section style={{ width: "100%", maxWidth: 480, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, padding: 28 }}>
        <p style={{ color: "var(--accent)", letterSpacing: "0.12em", fontSize: 12, fontWeight: 700 }}>
          ANAS OS
        </p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 30 }}>Workspace invitation</h1>

        {!checked ? (
          <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Checking your session…</p>
        ) : !email ? (
          <>
            <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
              Sign in with the exact email this invitation was sent to, then
              open this link again. ANAS OS accounts are created by the owner —
              there is no public registration.
            </p>
            <p>
              <Link
                href={`/login?next=${encodeURIComponent(pathname)}`}
                style={{
                  display: "inline-block",
                  background: "var(--accent)",
                  color: "var(--accent-foreground, #14100a)",
                  borderRadius: 10,
                  padding: "12px 18px",
                  fontWeight: 700,
                }}
              >
                Sign in to accept
              </Link>
            </p>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
              You are signed in as <strong style={{ color: "inherit" }}>{email}</strong>.
              Accepting joins that workspace with the role chosen by the
              person who invited you. Nothing happens until you click.
            </p>
            {error ? (
              <p role="alert" style={{ color: "var(--danger, #f97066)", lineHeight: 1.6 }}>{error}</p>
            ) : null}
            <button
              type="button"
              disabled={accepting}
              onClick={() => void handleAccept()}
              style={{
                border: 0,
                borderRadius: 10,
                padding: "12px 18px",
                fontWeight: 700,
                cursor: "pointer",
                background: "var(--accent)",
                color: "var(--accent-foreground, #14100a)",
                marginTop: 12,
              }}
            >
              {accepting ? "Accepting…" : "Accept invitation"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
