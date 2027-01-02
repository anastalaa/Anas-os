-- Operavia: AI gateway foundation (approval queue + request log)
-- Forward migration after 0007. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Security model:
-- - The AI never acts directly. It creates a proposal; a human with
--   authority approves or rejects it; only then can the execute function
--   perform a narrow allowlist of actions, re-checking the approver's
--   workspace permissions at execution time.
-- - Risk level is computed by the database from the action type, never
--   trusted from the client or a model.
-- - Sensitive action types (delete/export/share/external send) can be
--   proposed and reviewed, but execution is deliberately not implemented.
-- - ai_requests logs provider/model/cost metadata only. Prompt and
--   response content are not stored by default.

create table if not exists public.ai_action_proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete restrict,
  action_type text not null check (action_type in (
    'CREATE_TASK', 'CREATE_NOTE', 'UPDATE_TASK_STATUS',
    'DELETE_RECORD', 'EXPORT_DATA', 'SHARE_WORKSPACE', 'EXTERNAL_SEND'
  )),
  title text not null check (char_length(title) between 2 and 300),
  description text check (description is null or char_length(description) <= 2000),
  payload jsonb not null default '{}'::jsonb,
  risk_level text not null default 'HIGH'
    check (risk_level in ('LOW', 'MEDIUM', 'HIGH')),
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED', 'FAILED', 'EXPIRED')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  executed_at timestamptz,
  result jsonb,
  expires_at timestamptz not null default (now() + interval '7 days'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > created_at),
  check (expires_at <= created_at + interval '7 days')
);

create index if not exists ai_proposals_workspace_status_idx
  on public.ai_action_proposals (workspace_id, status, created_at desc);
create index if not exists ai_proposals_requester_idx
  on public.ai_action_proposals (requested_by, created_at desc);

create table if not exists public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null check (char_length(provider) between 1 and 80),
  model text not null check (char_length(model) between 1 and 120),
  purpose text not null check (char_length(purpose) between 1 and 80),
  status text not null default 'COMPLETED'
    check (status in ('COMPLETED', 'FAILED', 'BLOCKED')),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_requests_workspace_idx
  on public.ai_requests (workspace_id, created_at desc);

alter table public.ai_action_proposals enable row level security;
alter table public.ai_requests enable row level security;

drop policy if exists ai_proposals_select on public.ai_action_proposals;
create policy ai_proposals_select on public.ai_action_proposals
for select using (
  requested_by = auth.uid()
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
);

drop policy if exists ai_proposals_insert on public.ai_action_proposals;
create policy ai_proposals_insert on public.ai_action_proposals
for insert with check (
  requested_by = auth.uid()
  and status = 'PENDING'
  and public.has_workspace_permission(workspace_id, 'workspace', 'VIEW')
);

-- Decisions are made by the workspace owner or an ADMIN permission holder.
-- The guard trigger below enforces the exact transitions; this policy only
-- controls who can reach a row at all.
drop policy if exists ai_proposals_update on public.ai_action_proposals;
create policy ai_proposals_update on public.ai_action_proposals
for update using (
  exists (
    select 1 from public.workspaces w
    where w.id = workspace_id and w.owner_id = auth.uid()
  )
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
) with check (
  exists (
    select 1 from public.workspaces w
    where w.id = workspace_id and w.owner_id = auth.uid()
  )
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
);

-- No delete policy: proposals are an audit trail.

drop policy if exists ai_requests_select on public.ai_requests;
create policy ai_requests_select on public.ai_requests
for select using (
  user_id = auth.uid()
  or public.has_workspace_permission(workspace_id, 'workspace', 'ADMIN')
);

drop policy if exists ai_requests_insert on public.ai_requests;
create policy ai_requests_insert on public.ai_requests
for insert with check (
  user_id = auth.uid()
  and public.has_workspace_permission(workspace_id, 'workspace', 'VIEW')
);

-- No update/delete policies for ai_requests.

create or replace function public.ai_risk_for_action(action text)
returns text
language sql
immutable
as $$
  select case action
    when 'CREATE_TASK' then 'LOW'
    when 'CREATE_NOTE' then 'LOW'
    when 'UPDATE_TASK_STATUS' then 'MEDIUM'
    else 'HIGH'
  end;
$$;

create or replace function public.guard_ai_proposal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  executing boolean :=
    coalesce(current_setting('app.executing_ai_action', true), '') = 'on';
  is_authority boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'PENDING' then
      raise exception 'AI proposals must start PENDING';
    end if;
    if new.decided_by is not null or new.decided_at is not null
       or new.executed_at is not null or new.result is not null then
      raise exception 'AI proposals cannot be inserted pre-decided or pre-executed';
    end if;
    -- Risk is computed here, never trusted from the caller.
    new.risk_level := public.ai_risk_for_action(new.action_type);
    return new;
  end if;

  -- UPDATE: identity and content are immutable after proposal.
  if new.workspace_id <> old.workspace_id
     or new.requested_by <> old.requested_by
     or new.action_type <> old.action_type
     or new.title <> old.title
     or new.payload <> old.payload
     or new.risk_level <> old.risk_level
     or new.expires_at <> old.expires_at then
    raise exception 'AI proposal content is immutable';
  end if;

  if executing then
    if old.status = 'APPROVED' and new.status in ('EXECUTED', 'FAILED') then
      new.updated_at := now();
      new.version := old.version + 1;
      return new;
    end if;
    raise exception 'Invalid AI execution transition';
  end if;

  if old.status = 'PENDING' and new.status in ('APPROVED', 'REJECTED') then
    if old.expires_at <= now() then
      raise exception 'AI proposal has expired';
    end if;
    select exists (
      select 1 from public.workspaces w
      where w.id = old.workspace_id and w.owner_id = actor
    ) or public.has_workspace_permission(old.workspace_id, 'workspace', 'ADMIN')
    into is_authority;
    if not coalesce(is_authority, false) then
      raise exception 'Only the workspace owner or an ADMIN can decide AI proposals';
    end if;
    if new.decided_by is distinct from actor or new.decided_at is null then
      raise exception 'Decision must record the deciding user and time';
    end if;
    if new.executed_at is not null or new.result is not null then
      raise exception 'A decision cannot mark a proposal executed';
    end if;
    new.updated_at := now();
    new.version := old.version + 1;
    return new;
  end if;

  raise exception 'Invalid AI proposal transition: % -> %', old.status, new.status;
end;
$$;

drop trigger if exists ai_proposals_guard on public.ai_action_proposals;
create trigger ai_proposals_guard
before insert or update on public.ai_action_proposals
for each row execute function public.guard_ai_proposal();

create or replace function public.execute_ai_proposal(proposal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  proposal public.ai_action_proposals%rowtype;
  is_authority boolean;
  entity_id uuid;
  task_title text;
  note_title text;
begin
  if actor is null then
    raise exception 'Sign-in required';
  end if;

  select * into proposal
  from public.ai_action_proposals
  where id = proposal_id
  for update;

  if not found then
    raise exception 'Proposal not found';
  end if;
  if proposal.status <> 'APPROVED' then
    raise exception 'Only APPROVED proposals can execute';
  end if;
  if proposal.expires_at <= now() then
    raise exception 'Proposal has expired';
  end if;

  select exists (
    select 1 from public.workspaces w
    where w.id = proposal.workspace_id and w.owner_id = actor
  ) or public.has_workspace_permission(proposal.workspace_id, 'workspace', 'ADMIN')
  into is_authority;
  if not coalesce(is_authority, false) then
    raise exception 'Only the workspace owner or an ADMIN can execute AI proposals';
  end if;

  -- Narrow allowlist. Everything else stays reviewable but unexecutable.
  if proposal.action_type = 'CREATE_TASK' then
    if not public.has_workspace_permission(proposal.workspace_id, 'task', 'CREATE') then
      raise exception 'Approver no longer has task CREATE permission';
    end if;
    task_title := nullif(trim(proposal.payload ->> 'title'), '');
    if task_title is null or char_length(task_title) < 2 then
      raise exception 'Task title is required';
    end if;
    entity_id := gen_random_uuid();
    insert into public.tasks (
      id, workspace_id, title, description, status, priority,
      created_by, updated_by
    ) values (
      entity_id,
      proposal.workspace_id,
      left(task_title, 200),
      nullif(proposal.payload ->> 'description', ''),
      'TODO',
      case when proposal.payload ->> 'priority' in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')
        then (proposal.payload ->> 'priority')::public.task_priority
        else 'MEDIUM'::public.task_priority end,
      proposal.requested_by,
      actor
    );
  elsif proposal.action_type = 'CREATE_NOTE' then
    if not public.has_workspace_permission(proposal.workspace_id, 'note', 'CREATE') then
      raise exception 'Approver no longer has note CREATE permission';
    end if;
    note_title := nullif(trim(proposal.payload ->> 'title'), '');
    if note_title is null or char_length(note_title) < 2 then
      raise exception 'Note title is required';
    end if;
    entity_id := gen_random_uuid();
    insert into public.notes (
      id, workspace_id, title, content, plain_text, note_type,
      owner_id, created_by, updated_by
    ) values (
      entity_id,
      proposal.workspace_id,
      left(note_title, 200),
      jsonb_build_object('type', 'plain', 'text', coalesce(proposal.payload ->> 'body', '')),
      nullif(proposal.payload ->> 'body', ''),
      case when proposal.payload ->> 'note_type' in ('NOTE', 'IDEA', 'MEETING', 'REFERENCE', 'JOURNAL')
        then proposal.payload ->> 'note_type'
        else 'NOTE' end,
      proposal.requested_by,
      proposal.requested_by,
      actor
    );
  elsif proposal.action_type = 'UPDATE_TASK_STATUS' then
    if not public.has_workspace_permission(proposal.workspace_id, 'task', 'EDIT') then
      raise exception 'Approver no longer has task EDIT permission';
    end if;
    if (proposal.payload ->> 'status') not in ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED') then
      raise exception 'Invalid task status';
    end if;
    entity_id := (proposal.payload ->> 'task_id')::uuid;
    update public.tasks
    set status = (proposal.payload ->> 'status')::public.task_status,
        completed_at = case
          when proposal.payload ->> 'status' = 'DONE' then now()
          else null end,
        updated_by = actor
    where id = entity_id
      and workspace_id = proposal.workspace_id
      and deleted_at is null;
    if not found then
      raise exception 'Task not found in this workspace';
    end if;
  else
    raise exception 'Execution is not implemented for action type %', proposal.action_type;
  end if;

  perform set_config('app.executing_ai_action', 'on', true);
  update public.ai_action_proposals
  set status = 'EXECUTED',
      executed_at = now(),
      result = jsonb_build_object(
        'entity_id', entity_id,
        'action_type', proposal.action_type,
        'executed_by', actor
      )
  where id = proposal.id;

  return jsonb_build_object(
    'proposal_id', proposal.id,
    'entity_id', entity_id,
    'action_type', proposal.action_type,
    'status', 'EXECUTED'
  );
end;
$$;

revoke all on function public.execute_ai_proposal(uuid) from public;
grant execute on function public.execute_ai_proposal(uuid) to authenticated;
