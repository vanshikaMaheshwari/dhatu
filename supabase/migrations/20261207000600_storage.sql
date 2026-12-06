-- Storage buckets (all private) and per-role policies on storage.objects.
-- Paths: lot-photos/{uid}/..., repair-photos/{uid}/..., report-photos/reports/...
-- Photo EXIF is stripped in the browser (canvas re-encode) before upload.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('lot-photos',    'lot-photos',    false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('report-photos', 'report-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('repair-photos', 'repair-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.is_approved_business()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.businesses where profile_id = auth.uid() and status = 'approved') $$;
revoke execute on function public.is_approved_business() from public;
grant execute on function public.is_approved_business() to anon, authenticated, service_role;

-- Lot photos: workers upload into their own folder; buyers and auditors can view.
create policy lot_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'lot-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy lot_photos_view on storage.objects for select to authenticated
  using (bucket_id = 'lot-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.my_role() = 'auditor'
              or public.is_approved_business()));

-- Citizen report photos: anyone may upload (rate limit is on the report itself); officers view.
create policy report_photos_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'report-photos' and (storage.foldername(name))[1] = 'reports');
create policy report_photos_view on storage.objects for select to authenticated
  using (bucket_id = 'report-photos' and public.my_role() in ('officer', 'auditor'));

-- Repair photos: repairers upload into their own folder; auditors view.
create policy repair_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'repair-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy repair_photos_view on storage.objects for select to authenticated
  using (bucket_id = 'repair-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.my_role() = 'auditor'));
