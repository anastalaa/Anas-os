export default function OfflinePage() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <section style={{ maxWidth: 520, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, padding: 28 }}>
        <p style={{ color: "var(--accent)", letterSpacing: "0.12em", fontSize: 12, fontWeight: 700 }}>
          ANAS OS · OFFLINE
        </p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 30 }}>You are offline</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          ANAS OS keeps queued changes on this device and syncs them when the
          connection returns. Private pages are not cached for offline
          browsing, so reconnect to open your workspaces — anything you
          already queued is safe in the outbox.
        </p>
      </section>
    </main>
  );
}
