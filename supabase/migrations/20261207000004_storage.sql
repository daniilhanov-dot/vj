-- Этап 2: хранилище фото студий.
-- Бакет публичный: фото отдаются по прямой ссылке без авторизации. Списка файлов у anon нет.
-- <tenant_id>/config/  — фото из business.json, пишет только конвейер (service_role).
-- <tenant_id>/owner/   — фото владельца, переиздание конфига их не трогает.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-media', 'tenant-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy tenant_media_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'tenant-media'
    and (storage.foldername(name))[2] = 'owner'
    and (storage.foldername(name))[1] in
        (select m.tenant_id::text from public.tenant_members m where m.user_id = auth.uid()));

create policy tenant_media_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tenant-media'
    and (storage.foldername(name))[2] = 'owner'
    and (storage.foldername(name))[1] in
        (select m.tenant_id::text from public.tenant_members m where m.user_id = auth.uid()));

create policy tenant_media_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'tenant-media'
    and (storage.foldername(name))[2] = 'owner'
    and (storage.foldername(name))[1] in
        (select m.tenant_id::text from public.tenant_members m where m.user_id = auth.uid()))
  with check (bucket_id = 'tenant-media'
    and (storage.foldername(name))[2] = 'owner'
    and (storage.foldername(name))[1] in
        (select m.tenant_id::text from public.tenant_members m where m.user_id = auth.uid()));

create policy tenant_media_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tenant-media'
    and (storage.foldername(name))[2] = 'owner'
    and (storage.foldername(name))[1] in
        (select m.tenant_id::text from public.tenant_members m where m.user_id = auth.uid()));
