-- ANAS OS Phase 3-4 hardening
-- Forward migration: safe after 0001-0003 whether or not they were already
-- applied to a real Supabase project. Idempotent where practical.
-- Do not apply to production without the owner's explicit approval.

-- ---------------------------------------------------------------------------
-- 1. Permission parity: every TypeScript resource/action is seeded in SQL.
--    Fixes the missing COMMENT permission rows and the 13-vs-5 resource drift.
-- ---------------------------------------------------------------------------

insert into public.permissions (resource, action, description)
select r.resource, a.action, r.resource || ' ' || lower(a.action::text)
from (
  values
    ('workspace'), ('task'), ('project'), ('note'), ('document'),
    ('capture'), ('knowledge'), ('culinary'), ('career'), ('learning'),
    ('finance'), ('family'), ('vehicle')
) as r(resource)
cross join (
  values
    ('VIEW'::public.permission_action),
    ('COMMENT'::public.permission_action),
    ('CREATE'::public.permission_action),
    ('EDIT'::public.permission_action),
    ('DELETE'::public.permission_action),
    ('EXPORT'::public.permission_action),
    ('SHARE'::public.permission_action)
) as a(action)
on conflict (resource, action) do nothing;

-- OWNER and ADMIN receive the full seeded surface. ADMIN still cannot become
-- owner: ownership transfer is blocked by trigger below, not by grants.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('OWNER', 'ADMIN')
on conflict do nothing;

-- MANAGER and MEMBER: working access to knowledge-style modules, view-only
-- on sensitive modules until those modules ship with their own rules.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p
  on (
    p.resource in ('capture', 'knowledge', 'culinary', 'career', 'learning')
    and p.action in ('VIEW', 'COMMENT', 'CREATE', 'EDIT')
  )
  or (
    p.resource in ('finance', 'family', 'vehicle')
    and p.action = 'VIEW'
  )
  or (
    p.resource in ('task', 'project', 'note', 'document')
    and p.action = 'COMMENT'
  )
where r.name in ('MANAGER', 'MEMBER')
on conflict do nothing;

-- COLLABORATOR: view and comment on collaboration resources only.
-- No finance access.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p
  on p.resource in (
       'task', 'project', 'note', 'document',
       'capture', 'knowledge', 'culinary', 'career', 'learning'
     )
 and p.action in ('VIEW', 'COMMENT')
where r.name = 'COLLABORATOR'
on conflict do nothing;

-- VIEWER: read-only across seeded resources.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.action = 'VIEW'
where r.name = 'VIEWER'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. SECURITY DEFINER helpers must not be a probing oracle.
--    A signed-in caller may only evaluate their own membership/permissions.
--    Service-role callers (auth.uid() is null) keep server-side checks.
-- ---------------------------------------------------------------------------

create or replace function public.is_workspace_member(
  target_workspace uuid,
  target_user uuid default auth.uid()
)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    (auth.uid() is null or coalesce(target_user, auth.uid()) = auth.uid())
    and exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = target_workspace
        and wm.user_id = coalesce(target_user, auth.uid())
        and wm.status = 'ACTIVE'
    );
$$;

create or replace function public.is_workspace_owner(
  target_workspace uuid,
  target_user uuid default auth.uid()
)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    (auth.uid() is null or coalesce(target_user, auth.uid()) = auth.uid())
    and exists (
      select 1
      from public.workspaces w
      where w.id = target_workspace
        and w.owner_id = coalesce(target_user, auth.uid())
    );
$$;

create or replace function public.has_workspace_permission(
  target_workspace uuid,
  target_resource text,
  target_action public.permission_action,
  target_user uuid default auth.uid()
)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    (auth.uid() is null or coalesce(target_user, auth.uid()) = auth.uid())
    and (
      exists (
        select 1
        from public.workspaces w
        where w.id = target_workspace
          and w.owner_id = coalesce(target_user, auth.uid())
      )
      or exists (
        select 1
        from public.workspace_members wm
        join public.role_permissions rp on rp.role_id = wm.role_id
        join public.permissions p on p.id = rp.permission_id
        where wm.workspace_id = target_workspace
          and wm.user_id = coalesce(target_user, auth.uid())
          and wm.status = 'ACTIVE'
          and p.resource = target_resource
          and p.action = target_action
      )
    );
$$;

grant execute on function public.is_workspace_member(uuid, uuid) to authenticated;
grant execute on function public.is_workspace_owner(uuid, uuid) to authenticated;
grant execute on function public.has_workspace_permission(uuid, text, public.permission_action, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Immutable columns from the client.
--    Ownership, workspace placement, and authorship cannot be rewritten by
--    an UPDATE that merely passes an EDIT policy.
-- ---------------------------------------------------------------------------

create or replace function public.prevent_client_immutable_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  col text;
begin
  if auth.uid() is null then
    return new;
  end if;

  foreach col in array tg_argv loop
    if to_jsonb(old) -> col is distinct from to_jsonb(new) -> col then
      raise exception 'column % is immutable from the client', col
        using errcode = '42501';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists workspaces_owner_immutable on public.workspaces;
create trigger workspaces_owner_immutable
before update on public.workspaces
for each row execute function public.prevent_client_immutable_change('owner_id');

drop trigger if exists workspace_members_identity_immutable on public.workspace_members;
create trigger workspace_members_identity_immutable
before update on public.workspace_members
for each row execute function public.prevent_client_immutable_change('workspace_id', 'user_id');

drop trigger if exists tasks_identity_immutable on public.tasks;
create trigger tasks_identity_immutable
before update on public.tasks
for each row execute function public.prevent_client_immutable_change('workspace_id', 'created_by');

drop trigger if exists projects_identity_immutable on public.projects;
create trigger projects_identity_immutable
before update on public.projects
for each row execute function public.prevent_client_immutable_change('workspace_id', 'created_by', 'owner_id');

drop trigger if exists notes_identity_immutable on public.notes;
create trigger notes_identity_immutable
before update on public.notes
for each row execute function public.prevent_client_immutable_change('workspace_id', 'created_by', 'owner_id');

drop trigger if exists documents_identity_immutable on public.documents;
create trigger documents_identity_immutable
before update on public.documents
for each row execute function public.prevent_client_immutable_change('workspace_id', 'created_by', 'owner_id');

-- ---------------------------------------------------------------------------
-- 4. Member management cannot escalate privileges.
--    Only the workspace owner grants ADMIN; nobody grants a second OWNER
--    through a member row; non-owners cannot touch the owner's row or
--    change their own role.
-- ---------------------------------------------------------------------------

create or replace function public.guard_workspace_member_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  ws_owner uuid;
  new_role text;
begin
  if actor is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  select w.owner_id into ws_owner
  from public.workspaces w
  where w.id = coalesce(new.workspace_id, old.workspace_id);

  if tg_op = 'DELETE' then
    if old.user_id = ws_owner then
      raise exception 'the workspace owner membership cannot be removed'
        using errcode = '42501';
    end if;
    return old;
  end if;

  select r.name::text into new_role
  from public.roles r
  where r.id = new.role_id;

  if new_role = 'OWNER' and new.user_id <> ws_owner then
    raise exception 'OWNER cannot be granted through a member row'
      using errcode = '42501';
  end if;

  if actor <> ws_owner then
    if new_role in ('OWNER', 'ADMIN') then
      raise exception 'only the workspace owner can grant %', new_role
        using errcode = '42501';
    end if;

    if tg_op = 'UPDATE' then
      if old.user_id = ws_owner then
        raise exception 'the workspace owner membership cannot be modified'
          using errcode = '42501';
      end if;
      if old.user_id = actor and old.role_id is distinct from new.role_id then
        raise exception 'members cannot change their own role'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_members_guard on public.workspace_members;
create trigger workspace_members_guard
before insert or update or delete on public.workspace_members
for each row execute function public.guard_workspace_member_change();

-- ---------------------------------------------------------------------------
-- 5. Sync operations: membership-checked, client cannot forge completion.
-- ---------------------------------------------------------------------------

drop policy if exists sync_self_access on public.sync_operations;
drop policy if exists sync_self_select on public.sync_operations;
drop policy if exists sync_self_insert on public.sync_operations;
drop policy if exists sync_self_update on public.sync_operations;
drop policy if exists sync_self_delete on public.sync_operations;

create policy sync_self_select on public.sync_operations
for select using (user_id = auth.uid());

create policy sync_self_insert on public.sync_operations
for insert with check (
  user_id = auth.uid()
  and status = 'PENDING'
  and (workspace_id is null or public.is_workspace_member(workspace_id))
);

create policy sync_self_update on public.sync_operations
for update using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and status in ('PENDING', 'SYNCING', 'FAILED')
  and (workspace_id is null or public.is_workspace_member(workspace_id))
);

create policy sync_self_delete on public.sync_operations
for delete using (user_id = auth.uid() and status = 'PENDING');

-- ---------------------------------------------------------------------------
-- 6. updated_at / version maintained by the database, not by clients.
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.bump_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists workspaces_touch_updated_at on public.workspaces;
create trigger workspaces_touch_updated_at
before update on public.workspaces
for each row execute function public.touch_updated_at();

drop trigger if exists workspace_members_touch_updated_at on public.workspace_members;
create trigger workspace_members_touch_updated_at
before update on public.workspace_members
for each row execute function public.touch_updated_at();

drop trigger if exists tasks_bump_version on public.tasks;
create trigger tasks_bump_version
before update on public.tasks
for each row execute function public.bump_version();

drop trigger if exists projects_bump_version on public.projects;
create trigger projects_bump_version
before update on public.projects
for each row execute function public.bump_version();

drop trigger if exists notes_bump_version on public.notes;
create trigger notes_bump_version
before update on public.notes
for each row execute function public.bump_version();

drop trigger if exists documents_bump_version on public.documents;
create trigger documents_bump_version
before update on public.documents
for each row execute function public.bump_version();

-- ---------------------------------------------------------------------------
-- 7. Task references must stay inside the task's workspace.
-- ---------------------------------------------------------------------------

create or replace function public.validate_task_references()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assigned_to is not null and not exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = new.workspace_id
      and wm.user_id = new.assigned_to
      and wm.status = 'ACTIVE'
  ) then
    raise exception 'assigned_to must be an active member of the workspace'
      using errcode = '23514';
  end if;

  if new.parent_task_id is not null and (
    new.parent_task_id = new.id
    or not exists (
      select 1
      from public.tasks t
      where t.id = new.parent_task_id
        and t.workspace_id = new.workspace_id
    )
  ) then
    raise exception 'parent_task_id must reference a task in the same workspace'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_validate_references on public.tasks;
create trigger tasks_validate_references
before insert or update of assigned_to, parent_task_id, workspace_id on public.tasks
for each row execute function public.validate_task_references();

-- ---------------------------------------------------------------------------
-- 8. Profile bootstrap: never use the email address as a display name.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Small integrity/index additions.
--    resource_permissions stays deny-by-default for clients (no policy) until
--    its authorization API exists; expiry must at least be sane.
-- ---------------------------------------------------------------------------

do $$
begin
  alter table public.resource_permissions
    add constraint resource_permissions_expiry_after_creation
    check (expires_at is null or expires_at > created_at);
exception
  when duplicate_object then null;
end;
$$;

create index if not exists permissions_resource_idx
  on public.permissions (resource);
create index if not exists role_permissions_permission_idx
  on public.role_permissions (permission_id);
create index if not exists workspace_members_role_idx
  on public.workspace_members (role_id);
create index if not exists resource_permissions_subject_idx
  on public.resource_permissions (subject_type, subject_id);
