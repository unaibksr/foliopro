-- ============================================================================
-- FolioPro Supabase Schema (Clock-Skew-Safe Sync + Storage + Rate Limiting)
-- ============================================================================

-- 1. Trigger function to stamp server_updated_at atomically on every write
create or replace function public.stamp_server_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := now();
  return new;
end;
$$;

-- 2. Folders table
create table if not exists public.folders (
  id text primary key,
  user_id uuid not null default auth.uid(),
  name text not null,
  color text not null default '#B46E1E',
  updated_at bigint not null,
  server_updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  deleted_at bigint
);

create index if not exists idx_folders_user_id on public.folders (user_id);
create index if not exists idx_folders_updated_at on public.folders (updated_at desc);
create index if not exists idx_folders_server_updated_at on public.folders (user_id, server_updated_at);

drop trigger if exists trg_folders_server_updated_at on public.folders;
create trigger trg_folders_server_updated_at
  before insert or update on public.folders
  for each row
  execute function public.stamp_server_updated_at();

-- 3. Notes table
create table if not exists public.notes (
  id text primary key,
  user_id uuid not null default auth.uid(),
  title text not null default '',
  content text not null default '',
  folder_id text references public.folders (id) on delete set null,
  subject text,
  note_visibility text not null default 'private',
  assigned_student_ids text[] not null default '{}',
  pinned boolean not null default false,
  tags text[] not null default '{}',
  word_count integer not null default 0,
  reading_time integer not null default 0,
  updated_at bigint not null,
  server_updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  deleted_at bigint
);

-- Idempotent migration for existing databases created before student assignment sync
alter table public.notes
  add column if not exists note_visibility text not null default 'private';
alter table public.notes
  add column if not exists assigned_student_ids text[] not null default '{}';

create index if not exists idx_notes_user_id on public.notes (user_id);
create index if not exists idx_notes_folder_id on public.notes (folder_id);
create index if not exists idx_notes_subject on public.notes (subject);
create index if not exists idx_notes_updated_at on public.notes (updated_at desc);
create index if not exists idx_notes_server_updated_at on public.notes (user_id, server_updated_at);

drop trigger if exists trg_notes_server_updated_at on public.notes;
create trigger trg_notes_server_updated_at
  before insert or update on public.notes
  for each row
  execute function public.stamp_server_updated_at();

-- 4. Row Level Security (strict ownership checks with (select auth.uid()))
alter table public.folders enable row level security;
alter table public.notes enable row level security;

grant select, insert, update, delete on table public.folders to authenticated, service_role;
grant select, insert, update, delete on table public.notes to authenticated, service_role;

drop policy if exists "folders_select_own" on public.folders;
create policy "folders_select_own" on public.folders
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "folders_insert_own" on public.folders;
create policy "folders_insert_own" on public.folders
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "folders_update_own" on public.folders;
create policy "folders_update_own" on public.folders
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "folders_delete_own" on public.folders;
create policy "folders_delete_own" on public.folders
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "notes_select_own" on public.notes;
create policy "notes_select_own" on public.notes
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "notes_insert_own" on public.notes;
create policy "notes_insert_own" on public.notes
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "notes_update_own" on public.notes;
create policy "notes_update_own" on public.notes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "notes_delete_own" on public.notes;
create policy "notes_delete_own" on public.notes
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 5. Supabase Realtime publication
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'folders'
  ) then
    alter publication supabase_realtime add table public.folders;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notes'
  ) then
    alter publication supabase_realtime add table public.notes;
  end if;
end $$;

-- 6. Public Storage Bucket `note-images` (5 MB limit, WebP/PNG/JPEG/GIF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'note-images',
  'note-images',
  true,
  5242880,
  array['image/webp', 'image/png', 'image/jpeg', 'image/gif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "note_images_public_read" on storage.objects;
create policy "note_images_public_read" on storage.objects
  for select to public
  using (bucket_id = 'note-images');

drop policy if exists "note_images_auth_insert" on storage.objects;
create policy "note_images_auth_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "note_images_auth_update" on storage.objects;
create policy "note_images_auth_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "note_images_auth_delete" on storage.objects;
create policy "note_images_auth_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 7. Durable Postgres-backed rate limiting for Edge Functions (service_role only)
create table if not exists public.ai_rate_limits (
  rate_key text primary key,
  window_start timestamptz not null default now(),
  request_count integer not null default 1
);

alter table public.ai_rate_limits enable row level security;
-- No anon/authenticated policies: only accessible by service_role / RPC

create or replace function public.check_ai_rate_limit(
  p_key text,
  p_limit integer default 24,
  p_window_seconds integer default 60
)
returns table (
  allowed boolean,
  remaining integer,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => p_window_seconds);
  v_rec public.ai_rate_limits%rowtype;
begin
  -- Prune expired windows older than 1 hour to prevent unbounded table growth
  delete from public.ai_rate_limits
  where window_start + interval '1 hour' < v_now;

  insert into public.ai_rate_limits (rate_key, window_start, request_count)
  values (p_key, v_now, 1)
  on conflict (rate_key) do update
  set
    window_start = case
      when public.ai_rate_limits.window_start + v_window <= v_now then v_now
      else public.ai_rate_limits.window_start
    end,
    request_count = case
      when public.ai_rate_limits.window_start + v_window <= v_now then 1
      else public.ai_rate_limits.request_count + 1
    end
  returning * into v_rec;

  return query select
    (v_rec.request_count <= p_limit) as allowed,
    greatest(0, p_limit - v_rec.request_count) as remaining,
    (v_rec.window_start + v_window) as reset_at;
end;
$$;

revoke all on function public.check_ai_rate_limit(text, integer, integer) from public;
grant execute on function public.check_ai_rate_limit(text, integer, integer) to service_role;
