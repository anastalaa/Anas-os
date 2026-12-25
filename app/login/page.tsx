"use client";

import { Suspense, type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

function getSafeNextPath(candidate: string | null) {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\")) {
    return "/dashboard";
  }

  try {
    const destination = new URL(candidate, window.location.origin);
    if (destination.origin !== window.location.origin) return "/dashboard";
    return destination.pathname + destination.search + destination.hash;
  } catch {
    return "/dashboard";
  }
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setError("Supabase is not configured for this environment.");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        setError(signInError.message);
        return;
      }

      router.replace(getSafeNextPath(searchParams.get("next")));
      router.refresh();
    } catch {
      setError("Unable to sign in. Check the Supabase configuration and try again.");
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
        <h1 style={{ margin: "12px 0 8px", fontSize: 32 }}>Sign in</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.5 }}>
          Access your private command center.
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

          <label style={{ display: "grid", gap: 8 }}>
            <span>Password</span>
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              style={inputStyle}
            />
          </label>

          {error ? (
            <p role="alert" style={{ margin: 0, color: "var(--danger, #b42318)" }}>
              {error}
            </p>
          ) : null}

          <button disabled={loading} type="submit" style={buttonStyle}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
          <Link href="/forgot-password" style={{ color: "var(--muted)", textAlign: "center" }}>
            Forgot password?
          </Link>
        </form>
        <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5, marginTop: 20 }}>
          ANAS OS is private and invite-only. There is no public registration;
          accounts are created by the owner.
        </p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>Loading sign-in…</main>}>
      <LoginForm />
    </Suspense>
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
  color: "var(--accent-foreground, white)",
};
