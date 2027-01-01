-- Operavia: Culinary module (recipes with deterministic costing)
-- Forward migration after 0008. Do not apply to production without the
-- owner's explicit approval. Test on local/staging first.
--
-- Costing rule: ingredient unit costs are stored as integer cents in the
-- ingredients JSONB, and totals are computed by deterministic code
-- (lib/culinary/recipe.ts), never by an AI model.

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 200),
  description text check (description is null or char_length(description) <= 1000),
  category text not null default 'OTHER'
    check (category in ('STARTER', 'MAIN', 'DESSERT', 'BAKERY', 'SAUCE', 'DRINK', 'OTHER')),
  servings integer not null default 4 check (servings between 1 and 1000),
  prep_minutes integer not null default 0 check (prep_minutes between 0 and 10080),
  cook_minutes integer not null default 0 check (cook_minutes between 0 and 10080),
  ingredients jsonb not null default '[]'::jsonb
    check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 100),
  instructions text check (instructions is null or char_length(instructions) <= 20000),
  owner_id uuid not null references auth.users(id) on delete restrict,
  version bigint not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists recipes_workspace_updated_idx
  on public.recipes (workspace_id, updated_at desc)
  where deleted_at is null;

alter table public.recipes enable row level security;

drop policy if exists recipes_select on public.recipes;
create policy recipes_select on public.recipes
for select using (
  public.has_workspace_permission(workspace_id, 'culinary', 'VIEW')
);

drop policy if exists recipes_insert on public.recipes;
create policy recipes_insert on public.recipes
for insert with check (
  created_by = auth.uid()
  and public.has_workspace_permission(workspace_id, 'culinary', 'CREATE')
);

drop policy if exists recipes_update on public.recipes;
create policy recipes_update on public.recipes
for update using (
  public.has_workspace_permission(workspace_id, 'culinary', 'EDIT')
) with check (
  public.has_workspace_permission(workspace_id, 'culinary', 'EDIT')
);

-- Hard delete exists at the permission layer but the UI only soft-deletes.
drop policy if exists recipes_delete on public.recipes;
create policy recipes_delete on public.recipes
for delete using (
  public.has_workspace_permission(workspace_id, 'culinary', 'DELETE')
);

create or replace function public.guard_recipe()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id
       or new.created_by <> old.created_by
       or new.owner_id <> old.owner_id then
      raise exception 'Recipe workspace, creator, and owner are immutable';
    end if;
    new.updated_at := now();
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists recipes_guard on public.recipes;
create trigger recipes_guard
before update on public.recipes
for each row execute function public.guard_recipe();

create or replace function public.audit_recipe_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  summary jsonb;
begin
  summary := jsonb_build_object(
    'title', new.title,
    'category', new.category,
    'servings', new.servings,
    'deleted_at', new.deleted_at
  );
  if tg_op = 'UPDATE'
     and old.title = new.title
     and old.category = new.category
     and old.servings = new.servings
     and old.deleted_at is not distinct from new.deleted_at
     and old.ingredients = new.ingredients then
    return new;
  end if;
  insert into public.audit_logs (
    user_id, workspace_id, action, resource_type, resource_id, new_data
  ) values (
    auth.uid(),
    new.workspace_id,
    case
      when tg_op = 'INSERT' then 'recipe.created'
      when new.deleted_at is not null and old.deleted_at is null then 'recipe.deleted'
      else 'recipe.updated'
    end,
    'recipe',
    new.id,
    summary
  );
  return new;
end;
$$;

drop trigger if exists recipes_audit on public.recipes;
create trigger recipes_audit
after insert or update on public.recipes
for each row execute function public.audit_recipe_change();
