"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured for this environment.");
      return;
    }

    setLoading(true);
    try {
      await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      // Always show the same message, whether or not the account exists,
      // so this page cannot be used to probe registered emails.
      setSent(true);
    } catch {
      setSent(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ width: "100%", maxWidth: 440, padding: 36 }}>
        <p className="eyebrow">Operavia · Private · Invite-only</p>
        <h1 className="display-serif" style={{ margin: "16px 0 10px", fontSize: 40, lineHeight: 1.05 }}>Reset password</h1>
        {sent ? (
          <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
            If an account exists for that email, a reset link is on its way.
            The link expires, so use it soon after it arrives.
          </p>
        ) : (
          <>
            <p style={{ color: "var(--muted)", lineHeight: 1.5 }}>
              Enter your account email and we will send a reset link.
            </p>
            <form onSubmit={handleSubmit} style={{ display: "grid", gap: 16, marginTop: 24 }}>
              <label style={{ display: "grid", gap: 8 }}>
                <span>Email</span>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  style={inputStyle}
                />
              </label>
              {error ? (
                <p role="alert" style={{ margin: 0, color: "var(--danger, #f97066)" }}>{error}</p>
              ) : null}
              <button disabled={loading} type="submit" style={buttonStyle}>
                {loading ? "Sending…" : "Send reset link"}
              </button>
            </form>
          </>
        )}
        <p style={{ marginTop: 20 }}>
          <Link href="/login" style={{ color: "var(--accent)", fontWeight: 600 }}>
            Back to sign in
          </Link>
        </p>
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
