-- =============================================================================
-- SQL Test Suite: a line's manufacturer (migration 029)
--   Import keeps it (default null); the grid sets and clears it; a new sheet,
--   a re-import (kept groups), merge / unmerge and a new revision copy it.
-- =============================================================================

begin;

do $$
declare
  v_supplier uuid;
  v_supplier_b uuid;
  v_maker uuid;
  v_pm uuid := '00000000-0000-0000-0000-000000000b01';
  v_est uuid := '00000000-0000-0000-0000-000000000b02';
  v_project uuid;
  v_version uuid;
  v_version2 uuid;
  v_quote uuid;
  v_line uuid;
  v_count integer;
  v_g1 uuid;
  v_g2 uuid;
  v_groups jsonb;
  v_folder uuid;
  v_part_a uuid;
  v_part_b uuid;
  v_c4 uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_pm, 'ls.pm@mena.local', '{"full_name": "LS PM"}'),
    (v_est, 'ls.est@mena.local', '{"full_name": "LS Estimator"}');
  update public.profiles set role = 'pm' where id = v_pm;
  update public.profiles set role = 'estimator' where id = v_est;
  insert into public.suppliers (name) values ('LS SUPPLIER A') returning id into v_supplier;
  insert into public.suppliers (name) values ('LS SUPPLIER B') returning id into v_supplier_b;
  insert into public.suppliers (name) values ('LS MAKER') returning id into v_maker;
  -- A closer from A and its one equivalent from B (same folder).
  insert into public.part_folders (name) values ('LS closers') returning id into v_folder;
  insert into public.parts (sku, supplier_id, description, unit_cost, folder_id)
  values ('C-4', v_supplier, 'Closer', 110, v_folder) returning id into v_part_a;
  insert into public.parts (sku, supplier_id, description, unit_cost, folder_id)
  values ('B-C4', v_supplier_b, 'Closer B', 95, v_folder) returning id into v_part_b;

  v_groups := jsonb_build_array(
    jsonb_build_object('position', 1, 'group_key', 'G1', 'room_name', 'Entry', 'door_qty', 2,
      'match_status', 'manual', 'match_reason', 'Custom: Entry',
      'lines', jsonb_build_array(
        jsonb_build_object('position', 1, 'sku', 'CUSTOM-1', 'description', 'Custom pull', 'qty_per_door', 1,
          'unit_price', 12, 'origin', 'added', 'supplier_id', v_maker),
        jsonb_build_object('position', 2, 'sku', 'C-4', 'description', 'Closer', 'qty_per_door', 1,
          'unit_price', 110, 'origin', 'set'))),
    jsonb_build_object('position', 2, 'group_key', 'G2', 'room_name', 'Store', 'door_qty', 1,
      'match_status', 'manual', 'match_reason', 'Custom: Store', 'lines', '[]'::jsonb));

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_pm, 'role', 'authenticated')::text, true);
  insert into public.projects (reference_no, name, created_by, assigned_pm) values ('LS01', 'Maker Tower', v_pm, v_pm)
  returning id into v_project;
  insert into public.project_estimators (project_id, estimator_id, assigned_by) values (v_project, v_est, v_pm);

  perform set_config('request.jwt.claims', json_build_object('sub', v_est, 'role', 'authenticated')::text, true);
  v_version := public.import_quotation(v_project, 'Builder A', v_supplier, v_project::text || '/q.xlsx', 'q.xlsx', '{}', '[]', v_groups);
  select quote_id into v_quote from public.project_versions where id = v_version;

  -- Import keeps it; it defaults to null.
  select l.id into v_line from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version and l.sku = 'CUSTOM-1';
  if (select supplier_id from public.project_lines where id = v_line) is distinct from v_maker then
    raise exception 'TEST FAILED: Import must keep the line''s manufacturer!';
  end if;
  if (select l.supplier_id from public.project_lines l join public.door_groups g on g.id = l.group_id
      where g.version_id = v_version and l.sku = 'C-4') is not null then
    raise exception 'TEST FAILED: The manufacturer must default to null!';
  end if;

  -- The grid clears and sets it; saving other fields keeps it.
  perform public.save_project_lines(v_version, jsonb_build_array(jsonb_build_object('id', v_line, 'supplier_id', null)));
  if (select supplier_id from public.project_lines where id = v_line) is not null then
    raise exception 'TEST FAILED: save_project_lines must clear the manufacturer!';
  end if;
  perform public.save_project_lines(v_version, jsonb_build_array(jsonb_build_object('id', v_line, 'supplier_id', v_maker)));
  perform public.save_project_lines(v_version, jsonb_build_array(jsonb_build_object('id', v_line, 'qty_per_door', 2)));
  if (select supplier_id from public.project_lines where id = v_line) is distinct from v_maker then
    raise exception 'TEST FAILED: save_project_lines must set the manufacturer and keep it on other edits!';
  end if;

  -- The closer: A's part, with A chosen as its manufacturer.
  select l.id into v_c4 from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version and l.sku = 'C-4';
  perform public.save_project_lines(v_version, jsonb_build_array(
    jsonb_build_object('id', v_c4, 'part_id', v_part_a, 'supplier_id', v_supplier)));

  -- A new sheet copies it.
  perform public.add_quote_sheet(v_version, v_supplier_b, null, null);
  -- ...and a manufacturer follows the part it swaps to (migration 031).
  if (select l.supplier_id from public.project_lines l
      join public.door_groups g on g.id = l.group_id
      join public.quote_sheets s on s.id = l.sheet_id
      where g.version_id = v_version and s.supplier_id = v_supplier_b and l.part_id = v_part_b) is distinct from v_supplier_b then
    raise exception 'TEST FAILED: On the new sheet the swapped part''s manufacturer must be its supplier!';
  end if;
  select count(*) into v_count from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version and l.sku = 'CUSTOM-1' and l.supplier_id = v_maker;
  if v_count <> 2 then
    raise exception 'TEST FAILED: A new sheet must copy the manufacturer (% of 2 lines)', v_count;
  end if;

  -- Merge copies it onto the merged group; unmerge copies it back.
  select id into v_g1 from public.door_groups where version_id = v_version and group_key = 'G1';
  select id into v_g2 from public.door_groups where version_id = v_version and group_key = 'G2';
  perform public.merge_door_groups(v_g2, array[v_g1], 'Store / Entry',
    '{}'::uuid[],
    array(select l.id from public.project_lines l where l.group_id = v_g1));
  select count(*) into v_count from public.project_lines where group_id = v_g2 and sku = 'CUSTOM-1' and supplier_id = v_maker;
  if v_count <> 2 then
    raise exception 'TEST FAILED: Merge must copy the manufacturer (% of 2 lines)', v_count;
  end if;
  perform public.unmerge_door_group(v_g2);
  select count(*) into v_count from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version and l.sku = 'CUSTOM-1' and l.supplier_id = v_maker;
  if v_count <> 4 then
    raise exception 'TEST FAILED: Unmerge must copy the manufacturer (% of 4 lines)', v_count;
  end if;

  -- Re-import into the draft: the kept group keeps it.
  perform public.reimport_quotation(v_quote, v_project::text || '/q2.xlsx', 'q2.xlsx', '{}', '[]',
    jsonb_build_array(jsonb_build_object('position', 1, 'group_key', 'G2', 'room_name', 'Store', 'door_qty', 1,
      'match_status', 'manual', 'match_reason', 'Custom: Store',
      'carried_from_group_id', v_g2, 'lines', '[]'::jsonb)));
  select count(*) into v_count from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version and l.sku = 'CUSTOM-1' and l.supplier_id = v_maker;
  if v_count <> 2 then
    raise exception 'TEST FAILED: Re-import must keep the manufacturer of kept lines (% of 2)', v_count;
  end if;

  -- A new revision copies it.
  perform public.transition_version(v_version, 'submit', '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_pm, 'role', 'authenticated')::text, true);
  perform public.transition_version(v_version, 'approve', '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_est, 'role', 'authenticated')::text, true);
  v_version2 := public.create_revision(v_version);
  select count(*) into v_count from public.project_lines l join public.door_groups g on g.id = l.group_id
  where g.version_id = v_version2 and l.sku = 'CUSTOM-1' and l.supplier_id = v_maker;
  if v_count <> 2 then
    raise exception 'TEST FAILED: A new revision must copy the manufacturer (% of 2)', v_count;
  end if;

  execute 'reset role';
  raise notice 'ALL LINE SUPPLIER SQL TESTS PASSED.';
end $$;

rollback;
