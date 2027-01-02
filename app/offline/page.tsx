export default function OfflinePage() {
  return (
    <main className="shell" style={{ display: "grid", placeItems: "center" }}>
      <section className="glass glass-panel" style={{ width: "100%", maxWidth: 520, padding: 36 }}>
        <p className="eyebrow">
          Operavia · OFFLINE
        </p>
        <h1 className="display-serif" style={{ margin: "16px 0 10px", fontSize: 40, lineHeight: 1.05 }}>You are offline</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          Operavia keeps queued changes on this device and syncs them when the
          connection returns. Private pages are not cached for offline
          browsing, so reconnect to open your workspaces — anything you
          already queued is safe in the outbox.
        </p>
      </section>
    </main>
  );
}
