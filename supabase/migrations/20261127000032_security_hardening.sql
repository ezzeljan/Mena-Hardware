-- =============================================================================
-- Migration: 20261127000032_security_hardening.sql
--
-- Security review fixes:
--
--   1. CRITICAL: profile_directory (a security-definer view over profiles) was
--      writable by every signed-in user, and writes through it skipped the
--      profiles policies: anyone could make themselves an admin
--      (update profile_directory set role = 'admin'). It is read-only now.
--   2. Nothing in the API is usable without signing in: anon loses every table,
--      view, sequence and function grant in public (RLS already returned no
--      rows, but the grants were wide open), also for objects made later.
--   3. Trigger functions can't be called through /rest/v1/rpc any more.
--   4. Functions without a fixed search_path get one.
--   5. update_my_profile only accepts a photo in the user's own folder of the
--      avatars bucket (not any address on the internet).
--   6. The quotations bucket only takes .xlsx files up to 50 MB.
-- =============================================================================

-- 1. The directory is for reading (names, roles and photos of the team).
revoke insert, update, delete, truncate, references, trigger on public.profile_directory from authenticated, anon, public;
grant select on public.profile_directory to authenticated;

-- 2. Signed-out callers get nothing from the API schema.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
-- Functions are executable by PUBLIC by default (anon included). Every function
-- signed-in users use has its own grant to authenticated, so only PUBLIC and
-- anon lose access.
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- 3. Trigger functions run as triggers, not as API calls.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from authenticated, anon, public', f);
  end loop;
end $$;

-- 4. A fixed search_path, so a caller's schemas can't shadow what these use.
alter function public.set_updated_at() set search_path = public;
alter function public.enforce_version_status_transition() set search_path = public;
alter function public.enforce_own_avatar() set search_path = public;
alter function public.lock_project_versions(uuid) set search_path = public;
alter function public.project_of_storage_path(text) set search_path = public;

-- 5. A photo is a file the user uploaded to their own avatars folder.
create or replace function public.update_my_profile(p_full_name text, p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  v_url text := nullif(btrim(coalesce(p_avatar_url, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'Name is required' using errcode = '22023';
  end if;
  if length(v_name) > 120 then
    raise exception 'Name is too long' using errcode = '22023';
  end if;
  if v_url is not null and length(v_url) > 1000 then
    raise exception 'Photo address is too long' using errcode = '22023';
  end if;
  if v_url is not null
     and v_url !~ ('^https?://[^/?#]+/storage/v1/object/public/avatars/' || auth.uid()::text || '/[A-Za-z0-9._-]+(\?[^#]*)?$') then
    raise exception 'The photo must be uploaded from your account page' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = v_name,
      avatar_url = v_url
  where id = auth.uid();
end;
$$;

revoke execute on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- 6. Quotation uploads: Excel workbooks only, at most 50 MB.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
where id = 'quotations';
