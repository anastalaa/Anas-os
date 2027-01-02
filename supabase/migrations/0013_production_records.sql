-- Operavia: Inventory slice 4 (Culinary production records)
-- Forward migration after 0012. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Recording production writes OUT movements for matched ingredients
-- (application layer, lib/inventory/production.ts) and stores the plan
-- here: consumption lines, unmatched ingredients, theoretical vs actual
-- food cost. Unmatched ingredients stay visible until items exist for
-- them; nothing is consumed silently.

create table if not exists public.production_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  servings_produced integer not null check (servings_produced between 1 and 100000),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 200),
  unmatched jsonb not null default '[]'::jsonb
    check (jsonb_typeof(unmatched) = 'array' and jsonb_array_length(unmatched) <= 200),
  theoretical_cost_cents integer not null check (theoretical_cost_cents >= 0),
  actual_cost_cents integer check (actual_cost_cents is null or actual_cost_cents >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists production_records_workspace_created_idx
  on public.production_records (workspace_id, created_at desc);

create or replace function public.guard_production_record()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.recipes
    where id = new.recipe_id and workspace_id = new.workspace_id
  ) then
    raise exception 'Recipe does not belong to this workspace';
  end if;
  if not exists (
    select 1 from public.departments
    where id = new.department_id and workspace_id = new.workspace_id
  ) then
    raise exception 'Department does not belong to this workspace';
  end if;
  return new;
end;
$$;

drop trigger if exists production_records_guard on public.production_records;
create trigger production_records_guard
before insert on public.production_records
for each row execute function public.guard_production_record();

alter table public.production_records enable row level security;

-- Production history is append-only, like the movement ledger it writes.
drop policy if exists production_records_select on public.production_records;
create policy production_records_select on public.production_records
for select using (public.has_workspace_permission(workspace_id, 'inventory', 'VIEW'));
drop policy if exists production_records_insert on public.production_records;
create policy production_records_insert on public.production_records
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'inventory', 'CREATE')
);

create or replace function public.audit_production_record()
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
    'production.recorded',
    'production_record',
    new.id,
    jsonb_build_object(
      'recipe_id', new.recipe_id,
      'department_id', new.department_id,
      'servings_produced', new.servings_produced,
      'lines', jsonb_array_length(new.lines),
      'unmatched', jsonb_array_length(new.unmatched),
      'theoretical_cost_cents', new.theoretical_cost_cents,
      'actual_cost_cents', new.actual_cost_cents
    )
  );
  return new;
end;
$$;

drop trigger if exists production_records_audit on public.production_records;
create trigger production_records_audit
after insert on public.production_records
for each row execute function public.audit_production_record();
