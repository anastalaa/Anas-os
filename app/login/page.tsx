"use client";

import { Suspense, type FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiError, apiFetch, setToken } from "@/lib/api/client";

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

  async function submit(path: "/auth/login" | "/auth/bootstrap") {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string }>(path, {
        method: "POST",
        body: { email, password },
      });
      setToken(data.token);
      router.replace(getSafeNextPath(searchParams.get("next")));
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Unable to sign in. Check the API configuration and try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("/auth/login");
  }

  return (
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ width: "100%", maxWidth: 440, padding: 36 }}>
        <p className="eyebrow">Operavia · Private · Invite-only</p>
        <h1 className="display-serif" style={{ margin: "16px 0 10px", fontSize: 40, lineHeight: 1.05 }}>Sign in</h1>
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
          <button
            disabled={loading}
            type="button"
            onClick={() => void submit("/auth/bootstrap")}
            style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", textAlign: "center" }}
          >
            First run? Create the owner account
          </button>
        </form>
        <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5, marginTop: 20 }}>
          Operavia is private and invite-only. Owner creation works once, on a
          fresh backend; after that, accounts come from invitations.
        </p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="shell" style={{ display: "grid", placeItems: "center" }}><span className="chip">Loading sign-in…</span></main>}>
      <LoginForm />
    </Suspense>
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
  color: "var(--accent-foreground, white)",
};
