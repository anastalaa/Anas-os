# Operavia — Cloudflare backend migration plan

Owner decision 2027-01-02: move the backend to Cloudflare free tier and
rewrite it, instead of Supabase staging.

## Why / trade-offs accepted
- Cloudflare free: D1 5 GB total, R2 10 GB with free egress, Workers
  100k requests/day, no inactivity pause.
- Cost: Supabase gave Postgres + RLS + Auth + Storage. On Cloudflare we own
  all of it: D1 (SQLite) schema, our own auth (email/password, sessions),
  permission checks in the API layer (no RLS), R2 for documents.
- The Supabase code stays in the repo until the Cloudflare backend reaches
  parity and passes its own staging test. Nothing is deleted mid-migration.

## Slices
- C1 (this slice): D1 schema for core + inventory, auth core
  (PBKDF2 password hashing, hashed session tokens), permission guard
  reusing lib/permissions, tests. No UI change yet.
- C2: Workers API routes — auth, workspaces/members/invitations,
  tasks/projects/notes, with per-route permission checks and audit log.
- C3: Inventory API — departments, items, movements, counts, suppliers,
  purchase orders, production, reports data.
- C4: Documents on R2 (private bucket, signed downloads), Culinary,
  AI assistant proposals.
- C5: Frontend switch — API client replaces Supabase client page by page;
  offline outbox retargeted to the API.
- C6: Deploy on Cloudflare (owner creates account; wrangler config in
  repo), staging test with test data, then decide Supabase removal.

## Security rules carried over
- Invite-only, no public registration beyond owner bootstrap.
- Passwords: PBKDF2-SHA256, per-user salt, never stored or logged plain.
- Session tokens: random 32 bytes, only SHA-256 hash stored, expiry.
- Every API route checks workspace membership + resource permission
  server-side; the client is never trusted (RLS replacement).
- Movements/counts/orders/production stay append-only/final as in SQL.
- Secrets (wrangler secrets) never in repo or chat.
