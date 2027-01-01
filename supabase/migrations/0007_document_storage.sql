-- Operavia: private document storage
-- Forward migration after 0006. Do not apply to production without the
-- owner's explicit approval. Test on local/staging Supabase first.
--
-- Path convention: {workspace_id}/{document_id}/{version_number}/{filename}
-- The bucket is private. Files are reachable only through short-lived
-- signed URLs, and storage policies mirror document permissions, so a
-- protected metadata row never has an unprotected file behind it.

insert into storage.buckets (id, name, public, file_size_limit)
values ('operavia-documents', 'operavia-documents', false, 26214400)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

create or replace function public.storage_workspace_id(object_name text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case
    when split_part(object_name, '/', 1) ~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then split_part(object_name, '/', 1)::uuid
    else null
  end;
$$;

drop policy if exists anas_documents_select on storage.objects;
create policy anas_documents_select on storage.objects
for select using (
  bucket_id = 'operavia-documents'
  and public.has_workspace_permission(
    public.storage_workspace_id(name), 'document', 'VIEW'
  )
);

drop policy if exists anas_documents_insert on storage.objects;
create policy anas_documents_insert on storage.objects
for insert with check (
  bucket_id = 'operavia-documents'
  and (
    public.has_workspace_permission(
      public.storage_workspace_id(name), 'document', 'CREATE'
    )
    or public.has_workspace_permission(
      public.storage_workspace_id(name), 'document', 'EDIT'
    )
  )
);

drop policy if exists anas_documents_update on storage.objects;
create policy anas_documents_update on storage.objects
for update using (
  bucket_id = 'operavia-documents'
  and public.has_workspace_permission(
    public.storage_workspace_id(name), 'document', 'EDIT'
  )
) with check (
  bucket_id = 'operavia-documents'
  and public.has_workspace_permission(
    public.storage_workspace_id(name), 'document', 'EDIT'
  )
);

drop policy if exists anas_documents_delete on storage.objects;
create policy anas_documents_delete on storage.objects
for delete using (
  bucket_id = 'operavia-documents'
  and public.has_workspace_permission(
    public.storage_workspace_id(name), 'document', 'DELETE'
  )
);

create index if not exists notes_workspace_updated_idx
  on public.notes (workspace_id, updated_at desc)
  where deleted_at is null;
create index if not exists documents_workspace_updated_idx
  on public.documents (workspace_id, updated_at desc)
  where deleted_at is null;
