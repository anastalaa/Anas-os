"use client";

import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { validateNewPassword } from "@/lib/auth/password";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setHasSession(false);
      return;
    }
    supabase.auth.getUser().then(({ data: { user } }) => {
      setHasSession(Boolean(user));
    });
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const validationError = validateNewPassword(password, confirmation);
    if (validationError) {
      setError(validationError);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured for this environment.");
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Could not update the password. Request a new reset link and try again.");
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
        <h1 style={{ margin: "12px 0 8px", fontSize: 30 }}>Set a new password</h1>

        {hasSession === null ? (
          <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Checking your reset link…</p>
        ) : !hasSession ? (
          <>
            <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
              This reset link is missing, expired, or already used. Request a
              new one and open it in this browser.
            </p>
            <p>
              <Link href="/forgot-password" style={{ color: "var(--accent)", fontWeight: 600 }}>
                Request a new reset link
              </Link>
            </p>
          </>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 16, marginTop: 24 }}>
            <label style={{ display: "grid", gap: 8 }}>
              <span>New password</span>
              <input
                required
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                style={inputStyle}
              />
              <span style={{ color: "var(--muted)", fontSize: 13 }}>
                At least 12 characters, with lowercase, uppercase, and a number.
              </span>
            </label>
            <label style={{ display: "grid", gap: 8 }}>
              <span>Confirm password</span>
              <input
                required
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                style={inputStyle}
              />
            </label>
            {error ? (
              <p role="alert" style={{ margin: 0, color: "var(--danger, #f97066)" }}>{error}</p>
            ) : null}
            <button disabled={loading} type="submit" style={buttonStyle}>
              {loading ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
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
