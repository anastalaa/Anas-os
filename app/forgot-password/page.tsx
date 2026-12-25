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
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <section style={{ width: "100%", maxWidth: 440, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, padding: 28 }}>
        <p style={{ color: "var(--accent)", letterSpacing: "0.12em", fontSize: 12, fontWeight: 700 }}>
          ANAS OS
        </p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 30 }}>Reset password</h1>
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
  borderRadius: 10,
  padding: "12px 14px",
  background: "var(--background)",
  color: "inherit",
};

const buttonStyle = {
  border: 0,
  borderRadius: 10,
  padding: "12px 16px",
  fontWeight: 700,
  cursor: "pointer",
  background: "var(--accent)",
  color: "var(--accent-foreground, #14100a)",
};
