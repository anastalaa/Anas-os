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
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ width: "100%", maxWidth: 440, padding: 36 }}>
        <p className="eyebrow">Operavia · Private · Invite-only</p>
        <h1 className="display-serif" style={{ margin: "16px 0 10px", fontSize: 40, lineHeight: 1.05 }}>Set a new password</h1>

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
