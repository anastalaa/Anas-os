# Operavia

Private, modular, offline-first inventory and operations platform for a
restaurant/company — each department managed separately, under full control.

## Principles
- User-owned data
- Security before convenience
- Explicit permissions and least privilege
- Offline-first operation with conflict-aware synchronization
- AI constrained by authorization and provenance
- Deterministic business logic implemented in code
- No silent destructive actions
- Modular monolith before microservices

## Initial stack
- Next.js + React + TypeScript
- Supabase Auth/Postgres/Storage
- PostgreSQL full-text search + pgvector
- IndexedDB offline layer
- Zod validation
- Vitest + Playwright
- GitHub Actions

## Foundation status
The `codex/core-foundation` branch now contains the executable application shell, validated environment boundary, Supabase client boundaries, core PostgreSQL/RLS migration, and CI validation workflow.

Production credentials and production database changes are intentionally not included in source control.

## Security warning
This repository is currently public. Do not commit company, financial, authentication, production, or other private Operavia data. The repository should be switched to private before real company data or production configuration is introduced.

## Documentation
- `OPERAVIA_CONSTITUTION.md`
- `OPERAVIA_ENGINEERING.md`
- `supabase/migrations/0001_core_foundation.sql`
- `docs/architecture/`
- `docs/security/`
- `docs/ai/`
