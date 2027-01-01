-- Operavia: workspace invitations
-- Forward migration after 0005. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Security model:
-- - The raw invitation token is shown once to the inviter and never stored.
--   Only its SHA-256 hash is in the database, so a database leak does not
--   leak usable invitation links.
-- - Accepting requires being signed in with the exact invited email.
-- - OWNER can never be granted by invitation; ADMIN only by the owner.
-- - Invitations expire (max 14 days) and can be revoked.

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (
    email = lower(email)
    and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  role_id uuid not null references public.roles(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'PENDING'
    check (status in ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create unique index if not exists workspace_invitations_one_pending_per_email
  on public.workspace_invitations (workspace_id, email)
  where status = 'PENDING';
create index if not exists workspace_invitations_workspace_idx
  on public.workspace_invitations (workspace_id, status);

alter table public.workspace_invitations enable row level security;

drop policy if exists invitations_manage_select on public.workspace_invitations;
create policy invitations_manage_select on public.workspace_invitations
for select using (
  public.has_workspace_permission(workspace_id, 'workspace', 'SHARE')
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
);

drop policy if exists invitations_manage_insert on public.workspace_invitations;
create policy invitations_manage_insert on public.workspace_invitations
for insert with check (
  invited_by = auth.uid()
  and status = 'PENDING'
  and (
    public.has_workspace_permission(workspace_id, 'workspace', 'SHARE')
    or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
  )
);

drop policy if exists invitations_manage_update on public.workspace_invitations;
create policy invitations_manage_update on public.workspace_invitations
for update using (
  public.has_workspace_permission(workspace_id, 'workspace', 'SHARE')
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
) with check (
  public.has_workspace_permission(workspace_id, 'workspace', 'SHARE')
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
);

-- No delete policy: revoked/expired invitations stay as history.

create or replace function public.guard_workspace_invitation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  ws_owner uuid;
  role_name text;
  accepting boolean :=
    coalesce(current_setting('app.accepting_invitation', true), '') = 'on';
begin
  select w.owner_id into ws_owner
  from public.workspaces w
  where w.id = new.workspace_id;

  select r.name::text into role_name
  from public.roles r
  where r.id = new.role_id;

  if role_name = 'OWNER' then
    raise exception 'OWNER cannot be granted by invitation'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if role_name = 'ADMIN' and actor is distinct from ws_owner then
      raise exception 'only the workspace owner can invite an ADMIN'
        using errcode = '42501';
    end if;
    if new.expires_at > now() + interval '14 days' then
      raise exception 'invitations expire within 14 days'
        using errcode = '23514';
    end if;
    return new;
  end if;

  -- UPDATE: identity fields are immutable.
  if new.workspace_id is distinct from old.workspace_id
     or new.email is distinct from old.email
     or new.role_id is distinct from old.role_id
     or new.token_hash is distinct from old.token_hash
     or new.invited_by is distinct from old.invited_by then
    raise exception 'invitation identity fields are immutable'
      using errcode = '42501';
  end if;

  if old.status <> 'PENDING' then
    raise exception 'only pending invitations can change'
      using errcode = '42501';
  end if;

  if new.status = 'ACCEPTED' and not accepting then
    raise exception 'invitations are accepted through the accept function'
      using errcode = '42501';
  end if;

  if new.status not in ('PENDING', 'REVOKED', 'ACCEPTED') then
    raise exception 'invalid invitation status transition'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists workspace_invitations_guard on public.workspace_invitations;
create trigger workspace_invitations_guard
before insert or update on public.workspace_invitations
for each row execute function public.guard_workspace_invitation();

-- The member-escalation guard from 0004 must let the accept function insert
-- the invited membership (including an ADMIN invited by the owner), while
-- still blocking every direct client attempt. The accept function sets a
-- transaction-local flag that PostgREST clients cannot set.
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
  accepting boolean :=
    coalesce(current_setting('app.accepting_invitation', true), '') = 'on';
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

  if accepting then
    return new;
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

create or replace function public.accept_workspace_invitation(raw_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  actor_email text;
  invitation public.workspace_invitations%rowtype;
begin
  if actor is null then
    raise exception 'sign in before accepting an invitation'
      using errcode = '42501';
  end if;

  if raw_token is null or length(raw_token) < 32 or length(raw_token) > 128 then
    raise exception 'invalid invitation'
      using errcode = '42501';
  end if;

  select u.email into actor_email
  from auth.users u
  where u.id = actor;

  select * into invitation
  from public.workspace_invitations i
  where i.token_hash = encode(sha256(convert_to(raw_token, 'UTF8')), 'hex')
    and i.status = 'PENDING'
    and i.expires_at > now()
  for update;

  -- One generic error for unknown, expired, revoked, and wrong-email
  -- invitations, so tokens cannot be probed for information.
  if not found or actor_email is null or lower(actor_email) <> invitation.email then
    raise exception 'invalid or expired invitation'
      using errcode = '42501';
  end if;

  perform set_config('app.accepting_invitation', 'on', true);

  insert into public.workspace_members (
    workspace_id, user_id, role_id, status, joined_at
  ) values (
    invitation.workspace_id, actor, invitation.role_id, 'ACTIVE', now()
  )
  on conflict (workspace_id, user_id) do update
    set role_id = excluded.role_id,
        status = 'ACTIVE',
        joined_at = coalesce(public.workspace_members.joined_at, excluded.joined_at),
        updated_at = now();

  update public.workspace_invitations
  set status = 'ACCEPTED',
      accepted_by = actor,
      accepted_at = now()
  where id = invitation.id;

  return invitation.workspace_id;
end;
$$;

revoke all on function public.accept_workspace_invitation(text) from public;
grant execute on function public.accept_workspace_invitation(text) to authenticated;
