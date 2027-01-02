-- Operavia: Inventory slice 3 (suppliers, purchase orders, reception)
-- Forward migration after 0011. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Order lifecycle: DRAFT -> ORDERED -> RECEIVED, or CANCELLED. Receiving
-- (application layer, lib/inventory/purchase.ts) writes one priced IN
-- movement per line into the destination department, then marks the order
-- RECEIVED. RECEIVED and CANCELLED orders are final. The priced movements
-- are the price history; item unit cost is never overwritten silently.

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 160),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  note text check (note is null or char_length(note) <= 1000),
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  status text not null default 'DRAFT'
    check (status in ('DRAFT','ORDERED','RECEIVED','CANCELLED')),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 200),
  received_by uuid references auth.users(id) on delete restrict,
  received_at timestamptz,
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status = 'RECEIVED' and received_by is not null and received_at is not null)
    or (status <> 'RECEIVED' and received_by is null and received_at is null)
  )
);

create index if not exists purchase_orders_workspace_created_idx
  on public.purchase_orders (workspace_id, created_at desc);

create or replace function public.guard_purchase_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.suppliers
      where id = new.supplier_id and workspace_id = new.workspace_id
    ) then
      raise exception 'Supplier does not belong to this workspace';
    end if;
    if not exists (
      select 1 from public.departments
      where id = new.department_id and workspace_id = new.workspace_id
    ) then
      raise exception 'Department does not belong to this workspace';
    end if;
    return new;
  end if;
  if old.status in ('RECEIVED','CANCELLED') then
    raise exception 'A received or cancelled order is final';
  end if;
  if new.workspace_id <> old.workspace_id
     or new.supplier_id <> old.supplier_id
     or new.department_id <> old.department_id
     or new.created_by <> old.created_by then
    raise exception 'Order workspace, supplier, department, and creator are immutable';
  end if;
  if old.status = 'ORDERED' and new.lines <> old.lines then
    raise exception 'Lines of an ordered purchase cannot change; cancel and recreate';
  end if;
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists purchase_orders_guard on public.purchase_orders;
create trigger purchase_orders_guard
before insert or update on public.purchase_orders
for each row execute function public.guard_purchase_order();

drop trigger if exists suppliers_guard on public.suppliers;
create trigger suppliers_guard
before update on public.suppliers
for each row execute function public.guard_inventory_row();

alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;

drop policy if exists suppliers_select on public.suppliers;
create policy suppliers_select on public.suppliers
for select using (public.has_workspace_permission(workspace_id, 'supplier', 'VIEW'));
drop policy if exists suppliers_insert on public.suppliers;
create policy suppliers_insert on public.suppliers
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'supplier', 'CREATE')
);
drop policy if exists suppliers_update on public.suppliers;
create policy suppliers_update on public.suppliers
for update using (public.has_workspace_permission(workspace_id, 'supplier', 'EDIT'))
with check (public.has_workspace_permission(workspace_id, 'supplier', 'EDIT'));
drop policy if exists suppliers_delete on public.suppliers;
create policy suppliers_delete on public.suppliers
for delete using (public.has_workspace_permission(workspace_id, 'supplier', 'DELETE'));

drop policy if exists purchase_orders_select on public.purchase_orders;
create policy purchase_orders_select on public.purchase_orders
for select using (public.has_workspace_permission(workspace_id, 'purchase', 'VIEW'));
drop policy if exists purchase_orders_insert on public.purchase_orders;
create policy purchase_orders_insert on public.purchase_orders
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'purchase', 'CREATE')
);
drop policy if exists purchase_orders_update on public.purchase_orders;
create policy purchase_orders_update on public.purchase_orders
for update using (public.has_workspace_permission(workspace_id, 'purchase', 'EDIT'))
with check (public.has_workspace_permission(workspace_id, 'purchase', 'EDIT'));

create or replace function public.audit_purchase_order()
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
      when tg_op = 'INSERT' then 'purchase_order.created'
      else 'purchase_order.' || lower(new.status)
    end,
    'purchase_order',
    new.id,
    jsonb_build_object(
      'supplier_id', new.supplier_id,
      'department_id', new.department_id,
      'status', new.status,
      'lines', jsonb_array_length(new.lines)
    )
  );
  return new;
end;
$$;

drop trigger if exists purchase_orders_audit on public.purchase_orders;
create trigger purchase_orders_audit
after insert or update on public.purchase_orders
for each row execute function public.audit_purchase_order();
