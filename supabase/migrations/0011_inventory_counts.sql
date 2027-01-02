-- Operavia: Inventory slice 2 (physical counts, variance, expiry dates)
-- Forward migration after 0010. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- A count records theoretical vs counted quantities per item for one
-- department. Validating it (application layer, lib/inventory/count.ts)
-- writes one signed ADJUSTMENT movement per non-zero variance with the
-- count as reason, then marks the count VALIDATED. The movement ledger
-- remains the single source of truth; counts never edit stock directly.

alter table public.stock_movements
  add column if not exists expiry_date date;

create table if not exists public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict,
  status text not null default 'DRAFT'
    check (status in ('DRAFT','VALIDATED')),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 1000),
  note text check (note is null or char_length(note) <= 1000),
  counted_by uuid not null references auth.users(id) on delete restrict,
  validated_by uuid references auth.users(id) on delete restrict,
  validated_at timestamptz,
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status = 'DRAFT' and validated_by is null and validated_at is null)
    or (status = 'VALIDATED' and validated_by is not null and validated_at is not null)
  )
);

create index if not exists inventory_counts_workspace_created_idx
  on public.inventory_counts (workspace_id, created_at desc);

-- A validated count is final: no edits, no reopening.
create or replace function public.guard_inventory_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.departments
      where id = new.department_id and workspace_id = new.workspace_id
    ) then
      raise exception 'Department does not belong to this workspace';
    end if;
    return new;
  end if;
  if old.status = 'VALIDATED' then
    raise exception 'A validated count is final';
  end if;
  if new.workspace_id <> old.workspace_id
     or new.department_id <> old.department_id
     or new.created_by <> old.created_by
     or new.counted_by <> old.counted_by then
    raise exception 'Count workspace, department, and counter are immutable';
  end if;
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists inventory_counts_guard on public.inventory_counts;
create trigger inventory_counts_guard
before insert or update on public.inventory_counts
for each row execute function public.guard_inventory_count();

alter table public.inventory_counts enable row level security;

drop policy if exists inventory_counts_select on public.inventory_counts;
create policy inventory_counts_select on public.inventory_counts
for select using (public.has_workspace_permission(workspace_id, 'inventory', 'VIEW'));
drop policy if exists inventory_counts_insert on public.inventory_counts;
create policy inventory_counts_insert on public.inventory_counts
for insert with check (
  created_by = auth.uid()
  and counted_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'inventory', 'CREATE')
);
-- Editing a draft and validating both need EDIT; the guard trigger makes a
-- validated count immutable even for editors.
drop policy if exists inventory_counts_update on public.inventory_counts;
create policy inventory_counts_update on public.inventory_counts
for update using (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'))
with check (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'));

create or replace function public.audit_inventory_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    user_id, workspace_id, action, resource_type, resource_id, new_data
  ) values (
    auth.uid(),
    new.workspace_id,
    case
      when tg_op = 'INSERT' then 'inventory_count.created'
      when new.status = 'VALIDATED' and old.status = 'DRAFT' then 'inventory_count.validated'
      else 'inventory_count.updated'
    end,
    'inventory_count',
    new.id,
    jsonb_build_object(
      'department_id', new.department_id,
      'status', new.status,
      'lines', jsonb_array_length(new.lines)
    )
  );
  return new;
end;
$$;

drop trigger if exists inventory_counts_audit on public.inventory_counts;
create trigger inventory_counts_audit
after insert or update on public.inventory_counts
for each row execute function public.audit_inventory_count();
