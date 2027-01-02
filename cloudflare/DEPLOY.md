# Operavia — Cloudflare deploy (slice C6, staging)

Free tier only. No card. Test data only until the staging checklist passes.

## What gets created (owner's Cloudflare account)

- Worker `operavia-api` (the API)
- D1 database `operavia` (schema from `cloudflare/schema.sql`)
- R2 bucket `operavia-documents` (private; no public access)
- Pages project for the frontend, built with
  `NEXT_PUBLIC_OPERAVIA_API_URL=https://operavia-api.<account>.workers.dev`

## Steps

1. Owner creates a free Cloudflare account (email + password, verify email).
2. Owner creates an API token (My Profile → API Tokens → Create Token →
   custom) with: Workers Scripts Edit, D1 Edit, R2 Edit, Pages Edit,
   Account Settings Read — scoped to their account only. The token goes
   through Muse's Secure Vault, never in chat or in the repo.
3. Muse runs, with that token:
   - `wrangler d1 create operavia` → database_id into wrangler.toml
   - `wrangler d1 execute operavia --remote --file cloudflare/schema.sql`
   - `wrangler r2 bucket create operavia-documents`
   - `wrangler deploy` (from `cloudflare/`)
   - health check `GET /api/health`, then the smoke scenario against the
     live API with test data
4. Frontend: build and deploy to Pages with the API URL above; owner opens
   it on their phone, creates the owner account (bootstrap, once), creates
   a test company, and runs the inventory scenario.
5. Only after staging passes: decide Supabase removal, repo privacy, and
   real data. The API token can be revoked by the owner at any time.

## Rules

- Secrets never in chat, never in the repo.
- R2 bucket stays private; downloads go through the authenticated API.
- No paid plan, no card, without the owner's explicit approval.
