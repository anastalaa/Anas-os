-- Operavia staging verification (read-only).
-- Run in the Supabase SQL Editor AFTER applying migrations 0001 -> 0009.
-- Every row should return ok = true. This script changes nothing.

select 'core tables exist' as check_name,
  (
    select count(*) = 8 from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'profiles', 'workspaces', 'workspace_members', 'tasks',
        'projects', 'notes', 'documents', 'audit_logs'
      )
  ) as ok
union all
select 'feature tables exist (invitations, ai, recipes)',
  (
    select count(*) = 4 from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'workspace_invitations', 'ai_action_proposals',
        'ai_requests', 'recipes'
      )
  )
union all
select 'RLS enabled on sensitive tables',
  (
    select bool_and(relrowsecurity) from pg_class
    where relnamespace = 'public'::regnamespace
      and relname in (
        'workspaces', 'workspace_members', 'tasks', 'projects', 'notes',
        'documents', 'workspace_invitations', 'ai_action_proposals',
        'ai_requests', 'recipes'
      )
  )
union all
select 'permission resources seeded (13)',
  (select count(distinct resource) >= 13 from public.permissions)
union all
select 'roles seeded (6)',
  (select count(*) >= 6 from public.roles)
union all
select 'documents bucket exists and is private',
  exists (
    select 1 from storage.buckets
    where id = 'operavia-documents' and public = false
  )
union all
select 'accept_workspace_invitation function exists',
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'accept_workspace_invitation'
  )
union all
select 'execute_ai_proposal function exists',
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'execute_ai_proposal'
  )
union all
select 'ai proposal guard trigger exists',
  exists (
    select 1 from pg_trigger
    where tgname = 'ai_proposals_guard' and not tgisinternal
  )
union all
select 'recipe audit trigger exists',
  exists (
    select 1 from pg_trigger
    where tgname = 'recipes_audit' and not tgisinternal
  );
