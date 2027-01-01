import Link from "next/link";
import { Reveal } from "@/components/motion/reveal";

/**
 * Operavia home: liquid glass over the Midnight x Golden Hour x Industrial
 * mix. Private and invite-only, so this page introduces the system and
 * routes to sign-in; it never offers public registration.
 */

const modules = [
  {
    index: "01",
    title: "Tasks",
    description: "Priorities, assignments and due dates, scoped to each workspace and audit-logged.",
    tint: "",
  },
  {
    index: "02",
    title: "Projects",
    description: "Company and department projects with their own members and roles.",
    tint: "",
  },
  {
    index: "03",
    title: "Notes",
    description: "Private structured knowledge with accent-insensitive search, available offline.",
    tint: "",
  },
  {
    index: "04",
    title: "Documents",
    description: "Versioned files in private storage, opened only through short-lived signed links.",
    tint: "",
  },
  {
    index: "05",
    title: "Culinary",
    description: "Fiches techniques with deterministic ingredient costing. Code calculates, never guesses.",
    tint: " glass-olive",
  },
  {
    index: "06",
    title: "Inventory",
    description: "Stock, movements and counts per department, with alerts and full audit. Slice 1 in construction.",
    tint: " glass-olive",
  },
  {
    index: "07",
    title: "AI Assistant",
    description: "Proposes actions and waits for your approval. It never exceeds the role of the human it serves.",
    tint: " glass-amber",
  },
] as const;

const principles = [
  "Invite-only",
  "Offline-first",
  "AI approval queue",
  "Row-level security",
  "Audit trail",
] as const;

export default function HomePage() {
  return (
    <main className="shell">
      <section className="shell-inner">
        <header
          className="glass"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexWrap: "wrap",
            borderRadius: 999,
            padding: "10px 12px 10px 22px",
          }}
        >
          <span style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
            <strong className="grotesk" style={{ fontSize: 22, letterSpacing: "0.02em" }}>
              <span style={{ color: "var(--gold)" }}>O</span>peravia
            </strong>
            <span className="mono-label">Inventory &amp; operations control</span>
          </span>
          <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/login" className="btn-glass">
              Sign in
            </Link>
            <Link href="/dashboard" className="btn-gold">
              Open Command Center
            </Link>
          </span>
        </header>

        <Reveal>
        <p className="eyebrow" style={{ marginTop: 64 }}>
          Operavia · Private · Invite-only
        </p>
        <h1
          className="display-serif"
          style={{ fontSize: "clamp(3.2rem, 10vw, 6.5rem)", lineHeight: 0.98, margin: "20px 0 14px" }}
        >
          Bonsoir.
          <br />
          Voici ton systeme.
        </h1>
        <p style={{ color: "var(--muted)", fontSize: 19, lineHeight: 1.65, maxWidth: 740, margin: 0 }}>
          A private, modular, offline-first platform to control inventory and
          operations department by department — stock, culinary costing, tasks,
          documents and AI, each part managed separately, under your control.
        </p>
        </Reveal>

        <div style={{ display: "flex", gap: 10, marginTop: 30, flexWrap: "wrap" }}>
          {principles.map((principle) => (
            <span key={principle} className="chip">
              {principle}
            </span>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 16,
            marginTop: 44,
          }}
        >
          {modules.map((module, index) => (
            <Reveal key={module.title} delay={index * 0.06} style={{ height: "100%" }}>
            <article
              className={`glass${module.tint}`}
              style={{ padding: 26, display: "grid", gap: 10, alignContent: "start", height: "100%" }}
            >
              <span className="mono-label" style={{ color: "var(--gold)" }}>
                {module.index}
              </span>
              <strong className="display-serif" style={{ fontSize: 27, lineHeight: 1.1 }}>
                {module.title}
              </strong>
              <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>
                {module.description}
              </p>
            </article>
            </Reveal>
          ))}
        </div>

        <footer
          className="glass"
          style={{
            marginTop: 44,
            borderRadius: 999,
            padding: "14px 22px",
            display: "flex",
            justifyContent: "space-between",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <span className="mono-label" style={{ color: "#bef0cd" }}>
            {"> SYNC OK · RLS ACTIVE · AUDIT ON · NO PUBLIC SIGNUP"}
          </span>
          <span className="mono-label">Owner decides · AI proposes</span>
        </footer>
      </section>
    </main>
  );
}
