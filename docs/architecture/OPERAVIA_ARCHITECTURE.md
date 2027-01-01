# Operavia — Architecture

Status: working architecture, adopted 2026-12-24; reconsidered 2027-01-01
(renamed Operavia, inventory/company direction).
Owner: `anastalaa`. Development: Muse (Meta), taking over from the
ChatGPT/Codex foundation work in PR #1. This document is the source of truth
for how Operavia is built; when code and this document disagree, fix one of
them in the same change — never let them drift silently.

Operavia is a private, owner-led, modular, offline-first, permission-aware
inventory and operations platform for a restaurant/company, where each
department is managed separately with full control. It is not a public SaaS. No open
signup, no data shared between users by default, no sensitive action without
an explicit approval path, and no AI action beyond the permissions of the
human it acts for.

## 1. Shape of the system

A **modular monolith**: one Next.js application, one PostgreSQL database
(Supabase), clear internal module boundaries. No microservices until a
measured problem demands them — one owner, low running cost, and simple
operations beat distributed complexity at this scale.

```text
Browser / PWA (offline-capable)
  └─ Next.js app (React + TypeScript)
       ├─ app/            routes only: pages, layouts, route handlers
       ├─ lib/core/       auth, env, permissions, audit, errors, ids
       ├─ lib/modules/    one folder per module (tasks, notes, ...)
       ├─ lib/supabase/   browser / server / middleware clients
       └─ lib/ai/         AI gateway (later phase)
  └─ IndexedDB (offline cache + outbox queue)
Supabase
  ├─ Auth (invite-only; no public signup)
  ├─ PostgreSQL + Row Level Security on every table
  ├─ Storage (private buckets, signed URLs, RLS-backed policies)
  └─ pgvector (semantic search, later phase)
GitHub
  └─ source, PR review, CI (install -> typecheck -> unit tests -> build)
```

Rules that keep the monolith modular:

- Routes (`app/`) contain no business logic. A page calls a module service;
  a module service calls the database through a typed repository function.
- Modules never import each other's internals. Shared needs go through
  `lib/core/` or through a module's public `index.ts` contract.
- Every module owns: its tables (via migrations), its permission resources,
  its services, its UI components, and its tests.
- Deterministic logic (money, costing, permissions, sync conflict rules)
  is plain code with unit tests. AI proposes; code decides; the owner
  approves sensitive execution.

## 2. Modules and build order

Build vertical slices — one module working end to end (UI + service + RLS +
tests) before starting the next. Horizontal layers alone produce demos, not
a system.

| Order | Module | Slice that proves it |
|---|---|---|
| 0 | Core foundation (done, PR #1) | login, dashboard shell, env boundary, schema, RLS v1, CI green |
| 1 | Permissions hardening (Phase 3-4) | sensitive actions require approval in code; RLS escalation holes closed; RLS test matrix |
| 2 | Workspace bootstrap | owner creates first workspace, invites a member, roles enforced in UI and DB |
| 3 | Tasks & Projects | CRUD scoped by workspace + permission, audit entries |
| 4 | Notes & Documents | notes CRUD, document upload to private Storage, versions |
| 5 | Offline sync | IndexedDB cache + outbox, conflict detection on `version` |
| 6 | Knowledge search | full-text first, pgvector semantic search second |
| 7 | AI assistant | permission-aware retrieval, approval queue for sensitive actions |
| 8 | Culinary | recipes, fiches techniques, deterministic dish costing |
| 9 | Inventory | articles, departments/locations, movements, stock levels |
| 10 | Inventory control | physical counts, variance, alerts, suppliers/purchases |
| 11 | Inventory optimization | Culinary consumption, real food cost, reports |

Removed from planning 2027-01-01: Career & Learning, Finance, Family,
Vehicle, Automation.

Design system decision is still open: current code uses inline styles +
`app/globals.css`. Adopt Tailwind + shadcn/ui deliberately in one change
(with the dashboard restyled in the same PR), or stay with CSS variables and
a small component set. Do not mix both by accident.

## 3. Identity, workspaces, permissions

- Auth: Supabase Auth, invite-only. The owner invites; there is no public
  registration route. Signup, sign-out, and password reset are part of the
  workspace-bootstrap slice, not an afterthought.
- Workspaces: `PERSONAL`, `FAMILY`, `PROFESSIONAL`, `PROJECT`, `SHARED`.
  Every business row carries `workspace_id`. There is no global data.
- Roles: `OWNER`, `ADMIN`, `MANAGER`, `MEMBER`, `COLLABORATOR`, `VIEWER`.
- Actions: `VIEW`, `COMMENT`, `CREATE`, `EDIT`, `DELETE`, `EXPORT`,
  `SHARE`, `ADMIN`. (`NONE` is the absence of a grant, not an action; if it
  is ever needed as a value, add it to TypeScript and SQL in one change.)
- One source of truth for resources/actions: TypeScript constants in
  `lib/permissions/` and SQL seed data must match exactly. A test or a
  migration check enforces the match; the current 13-vs-5 resource drift
  and the unseeded `COMMENT` grant are Phase 3 fixes.
- Permission decision order, enforced in `decidePermission` itself — never
  left to callers:
  1. unauthenticated -> deny
  2. not a workspace member -> deny
  3. no grant for resource+action -> deny
  4. sensitive action (`DELETE`, `EXPORT`, `SHARE`, `ADMIN`) without
     recorded approval -> deny
  5. otherwise allow
- The database is the final boundary: RLS on every table, deny by default,
  policies written per action (view/create/edit/delete separately), never
  `for all` shortcuts on sensitive tables.

### RLS hardening required in Phase 4

Known holes from the PR #1 review, to close in a forward migration
(`0004_...sql`) if `0001`-`0003` were ever applied anywhere, or in place if
the owner confirms they only exist in this repo:

- `workspaces.owner_id` immutable from the client; an ADMIN must not be
  able to become owner by updating the row.
- `workspace_members` management must not let ADMIN/SHARE grant `OWNER`,
  demote/remove the owner, or escalate their own role.
- SECURITY DEFINER helpers must not accept a `target_user` parameter from
  API callers; they evaluate `auth.uid()` only, so they cannot be used as
  a membership/permission oracle for other users.
- `sync_operations` inserts require workspace membership; status
  transitions to `SYNCED`/`CONFLICT` are server-side only.
- Immutable columns on update: `created_by`, `workspace_id`, `owner_id`
  (tasks/projects/notes/documents). `assigned_to` and `parent_task_id`
  must belong to the same workspace (composite checks, not trust).
- `updated_at` and `version` maintained by triggers, not by clients.
- `resource_permissions`: either consulted by the permission check with
  `expires_at` honored, or removed until its API exists. No dead tables.
- Storage buckets private with policies mirroring document permissions;
  a protected metadata row with an unprotected file is not protection.
- RLS test matrix (owner/admin/manager/member/collaborator/viewer/anon x
  view/create/edit/delete x own/other workspace) runs before any migration
  is applied to a database containing real data. Escalation attempts are
  explicit test cases.

## 4. Data rules

- Migrations are forward-only once applied anywhere. Never edit applied
  history; add `000N_...sql`. No migration touches production without the
  owner's explicit approval for that migration.
- Every business table: `id uuid`, `workspace_id`, `created_by`,
  `updated_by`, `created_at`, `updated_at`, `version bigint`, soft delete
  (`deleted_at`) where recovery matters. Hard delete is a sensitive action.
- Audit: sensitive actions and permission changes write `audit_logs`
  (actor, workspace, action, resource, before/after summary). The AI's
  actions are audited with the human it acted for.
- Secrets never in the repo. `.env.example` documents names with empty
  values only. Public env (`NEXT_PUBLIC_*`) and server env are separate
  modules; server secrets are never imported by browser code. Empty string
  means unset.
- The repo goes private before any real personal, family, financial, or
  production data or configuration enters it. That timing is the owner's
  decision; the default recommendation is: before the first real workspace.

## 5. Offline and sync

Offline-first is a requirement, sequenced after the online core is correct:

1. Read cache in IndexedDB, scoped per user + workspace, cleared on sign-out.
2. Writes go to an outbox queue as operations (`CREATE/UPDATE/DELETE/
   RESTORE`) with `base_version` and client timestamp.
3. On reconnect, operations replay in order; the server checks membership
   and permissions again — offline never grants authority.
4. Version mismatch = conflict, surfaced to the user with both versions;
   no silent last-write-wins on meaningful data.
5. `devices` and `sync_operations` tables already exist as the starting
   schema; the engine, UI states, and conflict resolution are the slice.

## 6. AI assistant

AI is a layer on the system, never the system itself:

- AI Gateway: one entry point, model routing, per-request cost logging,
  rate limits. No module calls a model provider directly.
- Retrieval is permission-aware: the assistant only retrieves rows the
  requesting user could read through RLS. Embeddings (pgvector) inherit
  the same workspace/permission scoping; an embedding must never leak a
  document its owner cannot open.
- Separation of powers: AI analyzes and proposes; deterministic code
  validates; the owner approves sensitive execution (`DELETE`, `EXPORT`,
  `SHARE`, `ADMIN`, sending anything externally, spending money).
- Every AI-executed action is audit-logged with prompt summary, tools used,
  and the approving human where applicable.
- Specialist agents (culinary, finance, planning) are configurations of
  the same gateway with scoped tools — not separate systems with separate
  data access.

## 7. Repository and delivery workflow

- Branches: `main` is the default and eventual home of the product.
  `foundation` is an intermediate integration branch for PR #1 only; it
  exists because `main` already contains its own app-shell files, so
  merging `foundation` into `main` needs an explicit reconciliation change
  (Phase 0 decision, owner's call). Feature work happens on short-lived
  branches into the agreed integration branch; no long-lived parallel
  versions of the same files.
- One agent edits a set of files at a time; the other reviews. Claims are
  recorded in `CHAT_AGENTS.md` while both agents are involved. The owner
  approved Muse taking development over on 2026-12-24; coordination notes
  still go in that file so history stays readable.
- CI on every PR: `npm ci` with committed lockfile and pinned direct
  dependencies, typecheck, unit tests, production build. Fix the duplicate
  push+pull_request trigger runs. Add Playwright E2E (login, dashboard
  guard, workspace creation) once auth flows exist; add RLS tests in
  Phase 4. A green CI is necessary, never sufficient: review still reads
  the diff.
- Commits: small, conventional (`feat:`, `fix:`, `docs:`, `test:`, `ci:`),
  one concern each. Squash-merge PRs so `main` history stays readable.
- No merge, no production migration, no repo-visibility change, and no
  external sending without the owner's explicit approval for that action.

## 8. Decisions still owned by the owner

1. Repo visibility: when does `anastalaa/Anas-os` go private?
   (Recommendation: before the first real workspace/data.)
2. Migrations `0001`-`0003`: applied to any real Supabase project, or
   repo-only? (Decides Phase 4 migration strategy.)
3. `foundation`: intermediate branch with a planned reconciliation into
   `main`, or retarget PR #1 to `main` now?
4. Design system: Tailwind + shadcn/ui adoption, or CSS variables only?
5. Hosting and monthly budget ceiling for production (app host + Supabase
   plan), decided before the first production deploy — not before.

## 9. Immediate next steps

1. Review Phase 1-2 diff (Muse), fix findings if any.
2. Phase 3: permission decision enforces sensitive-action approval in code
   (started alongside this document), resource/action parity TS <-> SQL,
   `COMMENT` seed fix, permission test matrix.
3. Owner answers decisions 1-3 above.
4. Phase 4: RLS hardening migration + RLS tests, applied nowhere near
   production without explicit approval.
5. Phase 5: PR description and docs brought in line with reality.
6. Phase 6: merge gate — CI green, reviews done, owner approves merge.
7. Then vertical slices in the order of section 2.
