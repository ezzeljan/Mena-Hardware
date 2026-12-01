-- =============================================================================
-- SQL Test Suite: split one door off a group, or move it to a matching group
-- (migration 030), and create_revision keeping merged_from.
-- =============================================================================

begin;

do $$
declare
  v_supplier uuid;
  v_pm uuid := '00000000-0000-0000-0000-000000000c01';
  v_est uuid := '00000000-0000-0000-0000-000000000c02';
  v_other uuid := '00000000-0000-0000-0000-000000000c03';
  v_project uuid;
  v_version uuid;
  v_version2 uuid;
  v_sheet uuid;
  v_g1 uuid;
  v_g2 uuid;
  v_g3 uuid;
  v_new uuid;
  v_res uuid;
  v_lines jsonb;
  v_changed jsonb;
  v_groups jsonb;
  v_row public.door_groups;
  v_count int;
  v_failed boolean;
  v_m uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_pm, 'sd.pm@mena.local', '{"full_name": "SD PM"}'),
    (v_est, 'sd.est@mena.local', '{"full_name": "SD Estimator"}'),
    (v_other, 'sd.other@mena.local', '{"full_name": "SD Other"}');
  update public.profiles set role = 'pm' where id = v_pm;
  update public.profiles set role = 'estimator' where id in (v_est, v_other);
  insert into public.suppliers (name) values ('SD SUPPLIER') returning id into v_supplier;

  v_groups := jsonb_build_array(
    jsonb_build_object('position', 1, 'group_key', 'G1', 'room_name', 'Office', 'door_qty', 3,
      'door_size', '2040x820', 'leaf', 'Single', 'classification', 'Non rated',
      'match_status', 'manual', 'match_reason', 'Custom: Office',
      'lines', jsonb_build_array(
        jsonb_build_object('position', 1, 'sku', 'H-1', 'description', 'Hinge', 'qty_per_door', 3, 'unit_price', 10, 'origin', 'set'),
        jsonb_build_object('position', 2, 'sku', 'L-1', 'description', 'Lever', 'qty_per_door', 1, 'unit_price', 50, 'origin', 'set'))),
    jsonb_build_object('position', 2, 'group_key', 'G2', 'room_name', 'Store', 'door_qty', 2,
      'door_size', '2040x820', 'leaf', 'Single', 'classification', 'Non rated',
      'match_status', 'manual', 'match_reason', 'Custom: Store',
      'lines', jsonb_build_array(
        jsonb_build_object('position', 1, 'sku', 'H-1', 'description', 'Hinge', 'qty_per_door', 3, 'unit_price', 10, 'origin', 'set'),
        jsonb_build_object('position', 2, 'sku', 'L-2', 'description', 'Lock', 'qty_per_door', 1, 'unit_price', 80, 'origin', 'set'))),
    jsonb_build_object('position', 3, 'group_key', 'G3', 'room_name', 'Plant', 'door_qty', 1,
      'door_size', '2340x920', 'leaf', 'Single', 'classification', 'Non rated',
      'match_status', 'manual', 'match_reason', 'Custom: Plant',
      'lines', jsonb_build_array(
        jsonb_build_object('position', 1, 'sku', 'H-1', 'description', 'Hinge', 'qty_per_door', 3, 'unit_price', 10, 'origin', 'set'),
        jsonb_build_object('position', 2, 'sku', 'L-2', 'description', 'Lock', 'qty_per_door', 1, 'unit_price', 80, 'origin', 'set'))));

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_pm, 'role', 'authenticated')::text, true);
  insert into public.projects (reference_no, name, created_by, assigned_pm) values ('SD01', 'Door Tower', v_pm, v_pm)
  returning id into v_project;
  insert into public.project_estimators (project_id, estimator_id, assigned_by) values (v_project, v_est, v_pm);

  perform set_config('request.jwt.claims', json_build_object('sub', v_est, 'role', 'authenticated')::text, true);
  v_version := public.import_quotation(v_project, 'Builder A', v_supplier, v_project::text || '/q.xlsx', 'q.xlsx', '{}', '[]', v_groups);
  select id into v_sheet from public.quote_sheets where version_id = v_version;
  select id into v_g1 from public.door_groups where version_id = v_version and group_key = 'G1';
  select id into v_g2 from public.door_groups where version_id = v_version and group_key = 'G2';
  select id into v_g3 from public.door_groups where version_id = v_version and group_key = 'G3';

  -- One Office door with a lock instead of the lever.
  v_changed := jsonb_build_array(
    jsonb_build_object('sheet_id', v_sheet, 'position', 1, 'sku', 'H-1', 'description', 'Hinge', 'qty_per_door', 3, 'unit_price', 10, 'origin', 'set'),
    jsonb_build_object('sheet_id', v_sheet, 'position', 2, 'sku', 'l-2 ', 'description', 'Lock', 'qty_per_door', 1, 'unit_price', 80, 'origin', 'edited'));

  -- Someone outside the team can't.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  v_failed := false;
  begin
    perform public.split_door(v_g1, 0, v_changed, null);
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: Only the project team may split a door!';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_est, 'role', 'authenticated')::text, true);

  -- Split: its own group, door qty 1, the changed hardware, key G1~1, right after Office.
  v_new := public.split_door(v_g1, 0, v_changed, null);
  select * into v_row from public.door_groups where id = v_new;
  if v_row.group_key <> 'G1~1' or v_row.door_qty <> 1 or v_row.room_name <> 'Office' or v_row.position <> 2
     or v_row.door_size <> '2040x820' then
    raise exception 'TEST FAILED: Split group wrong: key %, qty %, room %, position %', v_row.group_key, v_row.door_qty, v_row.room_name, v_row.position;
  end if;
  if (select door_qty from public.door_groups where id = v_g1) <> 2 then
    raise exception 'TEST FAILED: The group must lose the split door!';
  end if;
  if (select count(*) from public.project_lines where group_id = v_new) <> 2
     or not exists (select 1 from public.project_lines where group_id = v_new and sku = 'l-2 ' and origin = 'edited') then
    raise exception 'TEST FAILED: The split group must get the given lines!';
  end if;
  if (select position from public.door_groups where id = v_g2) <> 3 then
    raise exception 'TEST FAILED: Later groups must move down one!';
  end if;

  -- Move: another Office door joins Store (same size, leaf, classification, hardware).
  v_res := public.split_door(v_g1, 0, v_changed, v_g2);
  if v_res <> v_g2 then
    raise exception 'TEST FAILED: Move must return the target group!';
  end if;
  select * into v_row from public.door_groups where id = v_g2;
  if v_row.door_qty <> 3 or v_row.room_name <> 'Store, Office' or jsonb_array_length(v_row.merged_from) <> 2
     or v_row.merged_from -> 1 ->> 'group_key' <> 'G1' or (v_row.merged_from -> 1 ->> 'door_qty')::numeric <> 1 then
    raise exception 'TEST FAILED: Target wrong: qty %, room %, merged_from %', v_row.door_qty, v_row.room_name, v_row.merged_from;
  end if;
  if (select door_qty from public.door_groups where id = v_g1) <> 1 then
    raise exception 'TEST FAILED: The group must lose the moved door!';
  end if;

  -- Not to a group with other hardware, or another size; not the only door.
  v_failed := false;
  begin
    perform public.split_door(v_g2, 0, v_changed || jsonb_build_array(jsonb_build_object(
      'sheet_id', v_sheet, 'position', 3, 'sku', 'X', 'description', 'Extra', 'qty_per_door', 1)), v_new);
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: A door must not move to a group with other hardware!';
  end if;
  v_failed := false;
  begin
    perform public.split_door(v_g2, 0, v_changed, v_g3);
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: A door must not move to a group with another door size!';
  end if;
  v_failed := false;
  begin
    perform public.split_door(v_g1, 0, v_changed, null);
  exception when others then v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST FAILED: The only door of a group must not split!';
  end if;

  -- A door of a merged group keeps its room; a part down to one door merges into the group again.
  v_lines := (select jsonb_agg(to_jsonb(l)) from public.project_lines l where l.group_id = v_g2);
  v_res := public.split_door(v_g2, 1, v_lines, v_new);
  select * into v_row from public.door_groups where id = v_g2;
  if v_row.door_qty <> 2 or jsonb_array_length(v_row.merged_from) <> 0 or v_row.room_name <> 'Store' or v_row.group_key <> 'G2' then
    raise exception 'TEST FAILED: Leaving its last other part, the group must be itself again: qty %, room %, key %, merged %',
      v_row.door_qty, v_row.room_name, v_row.group_key, v_row.merged_from;
  end if;
  select * into v_row from public.door_groups where id = v_new;
  if v_row.door_qty <> 2 or jsonb_array_length(v_row.merged_from) <> 0 or v_row.room_name <> 'Office' then
    raise exception 'TEST FAILED: An Office door back with the split Office door is one part: qty %, room %, merged %',
      v_row.door_qty, v_row.room_name, v_row.merged_from;
  end if;

  -- A Store door joins the split Office group: merged, then unmerged back.
  v_res := public.split_door(v_g2, 0, v_lines, v_new);
  select * into v_row from public.door_groups where id = v_new;
  if v_row.door_qty <> 3 or jsonb_array_length(v_row.merged_from) <> 2 then
    raise exception 'TEST FAILED: Joining from another room must merge: qty %, merged %', v_row.door_qty, v_row.merged_from;
  end if;

  -- A new revision keeps merged_from (so it can still be unmerged).
  perform public.transition_version(v_version, 'submit', '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_pm, 'role', 'authenticated')::text, true);
  perform public.transition_version(v_version, 'approve', '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_est, 'role', 'authenticated')::text, true);
  v_version2 := public.create_revision(v_version);
  select * into v_row from public.door_groups where version_id = v_version2 and group_key = 'G1~1';
  if jsonb_array_length(v_row.merged_from) <> 2 then
    raise exception 'TEST FAILED: A new revision must keep merged_from!';
  end if;
  perform public.unmerge_door_group(v_row.id);
  select count(*) into v_count from public.door_groups where version_id = v_version2;
  if v_count <> 5 then
    raise exception 'TEST FAILED: Unmerge after a revision: % groups, expected 5', v_count;
  end if;

  -- Merged from three rooms: when one room's last door leaves, its room
  -- leaves the name too; a part that still has doors keeps it (migration 031).
  select id into v_new from public.door_groups where version_id = v_version2 and group_key = 'G1~1';
  v_lines := (select jsonb_agg(to_jsonb(l)) from public.project_lines l where l.group_id = v_new);
  execute 'reset role';
  update public.door_groups
  set door_qty = 5, room_name = 'Office, Store, Lab',
      merged_from = jsonb_build_array(
        jsonb_build_object('group_key', 'G1', 'room_name', 'Office', 'door_qty', 3, 'door_tag', ''),
        jsonb_build_object('group_key', 'G2', 'room_name', 'Store', 'door_qty', 1, 'door_tag', ''),
        jsonb_build_object('group_key', 'G9', 'room_name', 'Lab', 'door_qty', 1, 'door_tag', ''))
  where id = v_new;
  execute 'set local role authenticated';
  v_m := public.split_door(v_new, 0, v_lines, null);
  if (select room_name from public.door_groups where id = v_new) <> 'Office, Store, Lab' then
    raise exception 'TEST FAILED: A part that still has doors keeps its room in the name!';
  end if;
  perform public.split_door(v_new, 1, v_lines, null);
  select * into v_row from public.door_groups where id = v_new;
  if v_row.room_name <> 'Office, Lab' or jsonb_array_length(v_row.merged_from) <> 2 or v_row.door_qty <> 3 then
    raise exception 'TEST FAILED: The Store room must leave the name: room %, merged %', v_row.room_name, v_row.merged_from;
  end if;
  -- Doors match ignoring a trailing tab or non-breaking space.
  perform public.split_door(v_new, 0,
    (select jsonb_agg(jsonb_set(e, '{description}', to_jsonb((e ->> 'description') || chr(9) || chr(160))))
     from jsonb_array_elements(v_lines) e),
    v_m);
  if (select door_qty from public.door_groups where id = v_m) <> 2 then
    raise exception 'TEST FAILED: Trailing tabs and non-breaking spaces must not stop a door matching!';
  end if;

  execute 'reset role';
  raise notice 'ALL SPLIT DOOR SQL TESTS PASSED.';
end $$;

rollback;
