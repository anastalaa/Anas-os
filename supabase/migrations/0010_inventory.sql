-- Operavia: Inventory slice 1 (departments, items, signed movements, stock)
-- Forward migration after 0009. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Control model: stock is never a mutable number. It is the sum of signed,
-- immutable movements (inventory_stock_levels view), mirrored by
-- deterministic code in lib/inventory/stock.ts. Movements cannot be updated
-- or deleted through RLS; corrections are new ADJUSTMENT movements with a
-- reason. Each department keeps its own stock, members and roles via the
-- workspace permission surface ('inventory' resource, seeded in 0004).

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  kind text not null default 'OTHER'
    check (kind in ('KITCHEN','PASTRY','BAR','SERVICE','CASHIER','OFFICE','CENTRAL_STORE','OTHER')),
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists departments_workspace_name_unique
  on public.departments (workspace_id, lower(name))
  where deleted_at is null;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 160),
  category text not null default 'General' check (char_length(category) <= 80),
  sku text check (sku is null or char_length(sku) <= 80),
  barcode text check (barcode is null or char_length(barcode) <= 80),
  unit text not null default 'PIECE'
    check (unit in ('KG','G','L','ML','PIECE','BOX')),
  unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0),
  min_stock numeric(14,3) not null default 0 check (min_stock >= 0),
  perishable boolean not null default false,
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists inventory_items_workspace_idx
  on public.inventory_items (workspace_id, name)
  where deleted_at is null;

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  to_department_id uuid references public.departments(id) on delete restrict,
  type text not null
    check (type in ('IN','OUT','TRANSFER','ADJUSTMENT','LOSS','RETURN')),
  quantity numeric(14,3) not null check (quantity <> 0),
  unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0),
  reason text check (reason is null or char_length(reason) <= 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (type = 'ADJUSTMENT' or quantity > 0),
  check (
    (type = 'TRANSFER' and to_department_id is not null and to_department_id <> department_id)
    or (type <> 'TRANSFER' and to_department_id is null)
  ),
  check (
    type not in ('LOSS','ADJUSTMENT')
    or (reason is not null and char_length(trim(reason)) >= 3)
  )
);

create index if not exists stock_movements_workspace_created_idx
  on public.stock_movements (workspace_id, created_at desc);
create index if not exists stock_movements_item_department_idx
  on public.stock_movements (item_id, department_id);

-- Same-workspace integrity: an item or department from another company can
-- never be moved here, even by a caller with CREATE in this workspace.
create or replace function public.guard_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.inventory_items
    where id = new.item_id and workspace_id = new.workspace_id
  ) then
    raise exception 'Item does not belong to this workspace';
  end if;
  if not exists (
    select 1 from public.departments
    where id = new.department_id and workspace_id = new.workspace_id
  ) then
    raise exception 'Department does not belong to this workspace';
  end if;
  if new.to_department_id is not null and not exists (
    select 1 from public.departments
    where id = new.to_department_id and workspace_id = new.workspace_id
  ) then
    raise exception 'Destination department does not belong to this workspace';
  end if;
  return new;
end;
$$;

drop trigger if exists stock_movements_guard on public.stock_movements;
create trigger stock_movements_guard
before insert on public.stock_movements
for each row execute function public.guard_stock_movement();

alter table public.departments enable row level security;
alter table public.inventory_items enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists departments_select on public.departments;
create policy departments_select on public.departments
for select using (public.has_workspace_permission(workspace_id, 'inventory', 'VIEW'));
drop policy if exists departments_insert on public.departments;
create policy departments_insert on public.departments
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'inventory', 'CREATE')
);
drop policy if exists departments_update on public.departments;
create policy departments_update on public.departments
for update using (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'))
with check (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'));
drop policy if exists departments_delete on public.departments;
create policy departments_delete on public.departments
for delete using (public.has_workspace_permission(workspace_id, 'inventory', 'DELETE'));

drop policy if exists inventory_items_select on public.inventory_items;
create policy inventory_items_select on public.inventory_items
for select using (public.has_workspace_permission(workspace_id, 'inventory', 'VIEW'));
drop policy if exists inventory_items_insert on public.inventory_items;
create policy inventory_items_insert on public.inventory_items
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'inventory', 'CREATE')
);
drop policy if exists inventory_items_update on public.inventory_items;
create policy inventory_items_update on public.inventory_items
for update using (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'))
with check (public.has_workspace_permission(workspace_id, 'inventory', 'EDIT'));
drop policy if exists inventory_items_delete on public.inventory_items;
create policy inventory_items_delete on public.inventory_items
for delete using (public.has_workspace_permission(workspace_id, 'inventory', 'DELETE'));

-- Movements are append-only: select + insert policies, nothing else.
drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements
for select using (public.has_workspace_permission(workspace_id, 'inventory', 'VIEW'));
drop policy if exists stock_movements_insert on public.stock_movements;
create policy stock_movements_insert on public.stock_movements
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'inventory', 'CREATE')
);

create or replace function public.guard_inventory_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id
       or new.created_by <> old.created_by then
      raise exception 'Workspace and creator are immutable';
    end if;
    new.updated_at := now();
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists departments_guard on public.departments;
create trigger departments_guard
before update on public.departments
for each row execute function public.guard_inventory_row();
drop trigger if exists inventory_items_guard on public.inventory_items;
create trigger inventory_items_guard
before update on public.inventory_items
for each row execute function public.guard_inventory_row();

create or replace function public.audit_stock_movement()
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
    'stock_movement.' || lower(new.type),
    'stock_movement',
    new.id,
    jsonb_build_object(
      'item_id', new.item_id,
      'department_id', new.department_id,
      'to_department_id', new.to_department_id,
      'quantity', new.quantity,
      'reason', new.reason
    )
  );
  return new;
end;
$$;

drop trigger if exists stock_movements_audit on public.stock_movements;
create trigger stock_movements_audit
after insert on public.stock_movements
for each row execute function public.audit_stock_movement();

-- Current stock per item per department. security_invoker keeps the
-- caller's RLS on stock_movements as the boundary.
create or replace view public.inventory_stock_levels
with (security_invoker = true) as
select
  workspace_id,
  item_id,
  department_id,
  sum(delta) as quantity
from (
  select
    workspace_id,
    item_id,
    department_id,
    case type
      when 'IN' then quantity
      when 'ADJUSTMENT' then quantity
      else -quantity
    end as delta
  from public.stock_movements
  union all
  select workspace_id, item_id, to_department_id, quantity
  from public.stock_movements
  where type = 'TRANSFER' and to_department_id is not null
) as effects
group by workspace_id, item_id, department_id;
