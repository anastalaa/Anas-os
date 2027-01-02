-- Operavia: audit trail for workspace content + member profile visibility
-- Forward migration after 0004. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.

-- ---------------------------------------------------------------------------
-- 1. Members can see the display name of people they share a workspace with.
--    Profiles stay private to everyone else.
-- ---------------------------------------------------------------------------

create or replace function public.shares_workspace_with(target_user uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.workspace_members mine
    join public.workspace_members theirs
      on theirs.workspace_id = mine.workspace_id
    where mine.user_id = auth.uid()
      and mine.status = 'ACTIVE'
      and theirs.user_id = target_user
      and theirs.status = 'ACTIVE'
  );
$$;

grant execute on function public.shares_workspace_with(uuid) to authenticated;

drop policy if exists profiles_workspace_select on public.profiles;
create policy profiles_workspace_select on public.profiles
for select using (
  id = auth.uid() or public.shares_workspace_with(id)
);

-- ---------------------------------------------------------------------------
-- 2. Audit trail: content changes are recorded by the database itself, so
--    no client (human or AI) can edit tasks/projects silently.
--    Only a summary is stored, never the full row content.
-- ---------------------------------------------------------------------------

create or replace function public.audit_workspace_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data jsonb;
  old_summary jsonb;
  new_summary jsonb;
begin
  if tg_op = 'DELETE' then
    row_data := to_jsonb(old);
  else
    row_data := to_jsonb(new);
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    old_summary := jsonb_build_object(
      'title', coalesce(to_jsonb(old) -> 'title', to_jsonb(old) -> 'name'),
      'status', to_jsonb(old) -> 'status',
      'priority', to_jsonb(old) -> 'priority',
      'deleted_at', to_jsonb(old) -> 'deleted_at'
    );
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new_summary := jsonb_build_object(
      'title', coalesce(to_jsonb(new) -> 'title', to_jsonb(new) -> 'name'),
      'status', to_jsonb(new) -> 'status',
      'priority', to_jsonb(new) -> 'priority',
      'deleted_at', to_jsonb(new) -> 'deleted_at'
    );
  end if;

  -- Skip no-op updates that change nothing auditable.
  if tg_op = 'UPDATE' and old_summary = new_summary then
    return new;
  end if;

  insert into public.audit_logs (
    user_id, workspace_id, action, resource_type, resource_id, old_data, new_data
  ) values (
    auth.uid(),
    (row_data ->> 'workspace_id')::uuid,
    tg_argv[0] || '.' || lower(tg_op),
    tg_argv[0],
    (row_data ->> 'id')::uuid,
    old_summary,
    new_summary
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_audit on public.tasks;
create trigger tasks_audit
after insert or update or delete on public.tasks
for each row execute function public.audit_workspace_change('task');

drop trigger if exists projects_audit on public.projects;
create trigger projects_audit
after insert or update or delete on public.projects
for each row execute function public.audit_workspace_change('project');

drop trigger if exists notes_audit on public.notes;
create trigger notes_audit
after insert or update or delete on public.notes
for each row execute function public.audit_workspace_change('note');

drop trigger if exists documents_audit on public.documents;
create trigger documents_audit
after insert or update or delete on public.documents
for each row execute function public.audit_workspace_change('document');

-- Audit entries are readable by the actor, and by workspace admins/owners
-- for their workspace. Nobody can insert, update, or delete audit rows
-- from the client: there is deliberately no such policy.
drop policy if exists audit_self_select on public.audit_logs;
drop policy if exists audit_workspace_select on public.audit_logs;
create policy audit_workspace_select on public.audit_logs
for select using (
  user_id = auth.uid()
  or (
    workspace_id is not null
    and public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
  )
);

-- ---------------------------------------------------------------------------
-- 3. Indexes for the task/project boards.
-- ---------------------------------------------------------------------------

create index if not exists tasks_workspace_status_due_idx
  on public.tasks (workspace_id, status, due_at)
  where deleted_at is null;
create index if not exists tasks_assigned_to_idx
  on public.tasks (assigned_to)
  where deleted_at is null;
create index if not exists projects_workspace_status_idx
  on public.projects (workspace_id, status)
  where deleted_at is null;
create index if not exists audit_logs_workspace_created_idx
  on public.audit_logs (workspace_id, created_at desc);
