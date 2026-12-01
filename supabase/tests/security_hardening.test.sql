-- =============================================================================
-- SQL Test Suite: security hardening (migration 032)
--   1. Nobody can write through profile_directory (it let anyone become admin).
--   2. Signed-out callers can't read tables or call functions.
--   3. Trigger functions aren't callable; triggers still run.
--   4. A profile photo must be in the user's own avatars folder.
-- =============================================================================

begin;

do $$
declare
  v_user uuid := '00000000-0000-0000-0000-000000000d01';
  v_failed boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_user, 'sec.viewer@mena.local', '{"full_name": "Sec Viewer"}');

  -- 1. A viewer can't promote themselves through the directory.
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_failed := false;
  begin
    update public.profile_directory set role = 'admin' where id = v_user;
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: profile_directory must not be writable!';
  end if;
  v_failed := false;
  begin
    delete from public.profile_directory where id = v_user;
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: profile_directory must not allow deletes!';
  end if;
  if not exists (select 1 from public.profile_directory where id = v_user) then
    raise exception 'TEST FAILED: Signed-in users must still read the directory!';
  end if;

  -- 4. Photos: only the user's own avatars folder.
  perform public.update_my_profile('Sec Viewer',
    'https://x.supabase.co/storage/v1/object/public/avatars/' || v_user || '/a1.webp?t=1');
  v_failed := false;
  begin
    perform public.update_my_profile('Sec Viewer', 'https://evil.example/track.png');
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: A photo from another site must be refused!';
  end if;
  v_failed := false;
  begin
    perform public.update_my_profile('Sec Viewer',
      'https://x.supabase.co/storage/v1/object/public/avatars/00000000-0000-0000-0000-000000000d99/a.webp');
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: Someone else''s photo folder must be refused!';
  end if;
  perform public.update_my_profile('Sec Viewer', null);

  -- 3. Trigger functions aren't API calls (triggers still run: the other suites).
  if has_function_privilege('authenticated', 'public.set_updated_at()', 'execute') then
    raise exception 'TEST FAILED: Trigger functions must not be callable!';
  end if;

  -- 2. Signed out: no tables, no functions.
  execute 'reset role';
  if has_table_privilege('anon', 'public.projects', 'select')
     or has_table_privilege('anon', 'public.profiles', 'select')
     or has_table_privilege('anon', 'public.profile_directory', 'select') then
    raise exception 'TEST FAILED: Signed-out callers must not read tables!';
  end if;
  if has_function_privilege('anon', 'public.can_view_project(uuid)', 'execute')
     or has_function_privilege('anon', 'public.update_door_group_pm_remark(uuid, text)', 'execute') then
    raise exception 'TEST FAILED: Signed-out callers must not call functions!';
  end if;
  if not has_function_privilege('authenticated', 'public.can_view_project(uuid)', 'execute') then
    raise exception 'TEST FAILED: Signed-in users must keep the policy helpers!';
  end if;

  raise notice 'ALL SECURITY HARDENING SQL TESTS PASSED.';
end $$;

rollback;
