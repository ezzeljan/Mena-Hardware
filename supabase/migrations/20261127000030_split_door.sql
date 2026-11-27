-- =============================================================================
-- Migration: 20261127000030_split_door.sql
--
-- The Hardware grid's individual-doors view. Every door of a group has the
-- group's hardware; when the estimator changes one door's hardware they can
-- apply it to the whole group (an ordinary save), or:
--
--   split_door(group, part, lines, null)    the door becomes its own group
--                                           (door qty 1) with the given lines
--   split_door(group, part, lines, target)  the door joins `target`, a group
--                                           with the same door size, leaf,
--                                           classification and hardware
--
-- `part` says which door: its index in the group's merged_from (0 when the
-- group isn't merged), so a door keeps the room it came from. The group it
-- leaves loses one door (and, when merged, one from that part). A group a
-- door joins remembers it in merged_from, so Unmerge gives it back.
--
-- Split groups get the key "<key>~<n>"; "<key>" stays the quotation's key, so
-- the grid still finds what the quotation said about the door.
--
-- Also:
--   - create_revision now copies merged_from (it was dropped, so a merged or
--     split group couldn't be unmerged in the next revision)
--   - unmerge_door_group gives a part whose key is taken (a door moved in from
--     a group that still exists) the key "<key>~<n>" instead of failing
-- =============================================================================

-- A door group key without the "~<n>" a split adds.
create or replace function public.base_group_key(p_key text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(coalesce(p_key, ''), '~[0-9]+$', '')
$$;

-- What makes two doors' hardware the same: per sheet, every line's part
-- number, description, qty per door and unit price (order doesn't matter).
create or replace function public.hardware_signature(p_lines jsonb)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(string_agg(s, E'\n' order by s), '')
  from (
    select concat_ws('|',
             l ->> 'sheet_id',
             upper(btrim(coalesce(l ->> 'sku', ''))),
             lower(btrim(coalesce(l ->> 'description', ''))),
             trim_scale(coalesce((l ->> 'qty_per_door')::numeric, 0))::text,
             coalesce(trim_scale((l ->> 'unit_price')::numeric)::text, '-')) as s
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
  ) x
$$;

create or replace function public.split_door(
  p_group uuid,
  p_part int,
  p_lines jsonb,
  p_target uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group public.door_groups;
  v_target public.door_groups;
  v_parts jsonb;
  v_part jsonb;
  v_door jsonb;
  v_left jsonb;
  v_new uuid;
  v_key text;
  v_n int;
  v_idx int;
  v_room text;
begin
  select * into v_group from public.door_groups where id = p_group;
  if not found then
    raise exception 'Door group not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_project_content(public.project_of_version(v_group.version_id)) then
    raise exception 'Only the project team can change door groups' using errcode = '42501';
  end if;
  if v_group.door_qty <= 1 then
    raise exception 'This is the group''s only door: edit the group instead' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'The door''s hardware is missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where not exists (
      select 1 from public.quote_sheets s
      where s.id = (l ->> 'sheet_id')::uuid and s.version_id = v_group.version_id
    )
  ) then
    raise exception 'Every hardware line must be on one of the version''s sheets' using errcode = '22023';
  end if;

  -- Which door: a part of a merged group, else the group itself.
  v_parts := coalesce(v_group.merged_from, '[]'::jsonb);
  if jsonb_array_length(v_parts) >= 2 then
    if p_part is null or p_part < 0 or p_part >= jsonb_array_length(v_parts) then
      raise exception 'Door not found in this group' using errcode = '22023';
    end if;
    v_part := v_parts -> p_part;
  else
    if coalesce(p_part, 0) <> 0 then
      raise exception 'Door not found in this group' using errcode = '22023';
    end if;
    v_part := jsonb_build_object('group_key', v_group.group_key, 'room_name', v_group.room_name,
                                 'door_qty', v_group.door_qty, 'door_tag', v_group.door_tag);
  end if;
  v_door := jsonb_build_object(
    'group_key', public.base_group_key(v_part ->> 'group_key'),
    'room_name', v_part ->> 'room_name',
    'door_qty', 1,
    'door_tag', coalesce(v_part ->> 'door_tag', ''));

  if p_target is not null then
    select * into v_target from public.door_groups where id = p_target;
    if not found or v_target.version_id <> v_group.version_id then
      raise exception 'The group to move the door to is not in this version' using errcode = '22023';
    end if;
    if v_target.id = v_group.id then
      raise exception 'The door is already in that group' using errcode = '22023';
    end if;
    if lower(btrim(v_target.door_size)) <> lower(btrim(v_group.door_size))
       or lower(btrim(v_target.leaf)) <> lower(btrim(v_group.leaf))
       or lower(btrim(v_target.classification)) <> lower(btrim(v_group.classification)) then
      raise exception '"%" has a different door size, leaf or classification', v_target.room_name using errcode = '22023';
    end if;
    if public.hardware_signature(p_lines) <> public.hardware_signature((
         select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) from public.project_lines l where l.group_id = v_target.id)) then
      raise exception '"%" doesn''t have the same hardware as this door', v_target.room_name using errcode = '22023';
    end if;
  end if;

  -- The group the door leaves: one door fewer (and one fewer from its part).
  if jsonb_array_length(v_parts) >= 2 then
    if (v_part ->> 'door_qty')::numeric > 1 then
      v_left := jsonb_set(v_parts, array[p_part::text, 'door_qty'], to_jsonb((v_part ->> 'door_qty')::numeric - 1));
    else
      v_left := v_parts - p_part;
    end if;
    if jsonb_array_length(v_left) = 1 then
      -- One part left: the group is that part again.
      update public.door_groups
      set door_qty = door_qty - 1,
          merged_from = '[]'::jsonb,
          room_name = v_left -> 0 ->> 'room_name',
          door_tag = coalesce(v_left -> 0 ->> 'door_tag', ''),
          group_key = case
            when exists (select 1 from public.door_groups o
                         where o.version_id = v_group.version_id and o.id <> v_group.id
                           and o.group_key = v_left -> 0 ->> 'group_key')
            then group_key else v_left -> 0 ->> 'group_key' end
      where id = v_group.id;
    else
      update public.door_groups set door_qty = door_qty - 1, merged_from = v_left where id = v_group.id;
    end if;
  else
    update public.door_groups set door_qty = door_qty - 1 where id = v_group.id;
  end if;

  if p_target is null then
    -- Its own group, right after the one it left.
    v_n := 1;
    loop
      v_key := (v_door ->> 'group_key') || '~' || v_n;
      exit when not exists (
        select 1 from public.door_groups where version_id = v_group.version_id and group_key = v_key);
      v_n := v_n + 1;
    end loop;

    update public.door_groups set position = position + 1
    where version_id = v_group.version_id and position > v_group.position;

    insert into public.door_groups
      (version_id, position, group_key, room_name, classification, leaf, door_size, door_qty,
       matched_set_id, match_status, match_score, match_reason, pm_remarks, door_tag)
    values
      (v_group.version_id, v_group.position + 1, v_key, v_door ->> 'room_name',
       v_group.classification, v_group.leaf, v_group.door_size, 1,
       v_group.matched_set_id, v_group.match_status, v_group.match_score, v_group.match_reason,
       '', v_door ->> 'door_tag')
    returning id into v_new;

    insert into public.project_lines
      (group_id, sheet_id, position, sku, description, qty_per_door, unit_price, origin, part_id,
       mhqt_remarks, review_flag, supplier_id)
    select v_new, (l ->> 'sheet_id')::uuid,
           coalesce((l ->> 'position')::int, (row_number() over (partition by l ->> 'sheet_id'))::int),
           coalesce(l ->> 'sku', ''), coalesce(l ->> 'description', ''),
           coalesce((l ->> 'qty_per_door')::numeric, 1), (l ->> 'unit_price')::numeric,
           coalesce(l ->> 'origin', 'edited')::public.line_origin, (l ->> 'part_id')::uuid,
           coalesce(l ->> 'mhqt_remarks', ''), coalesce(l ->> 'review_flag', ''), (l ->> 'supplier_id')::uuid
    from jsonb_array_elements(p_lines) l;

    return v_new;
  end if;

  -- Joins the target: one door more, remembered in merged_from.
  v_parts := coalesce(v_target.merged_from, '[]'::jsonb);
  if jsonb_array_length(v_parts) < 2 then
    v_parts := jsonb_build_array(jsonb_build_object(
      'group_key', v_target.group_key, 'room_name', v_target.room_name,
      'door_qty', v_target.door_qty, 'door_tag', v_target.door_tag));
  end if;
  select (ord - 1)::int into v_idx
  from jsonb_array_elements(v_parts) with ordinality as e(p, ord)
  where public.base_group_key(p ->> 'group_key') = v_door ->> 'group_key'
    and p ->> 'room_name' = v_door ->> 'room_name'
  limit 1;
  if v_idx is not null then
    v_parts := jsonb_set(v_parts, array[v_idx::text, 'door_qty'], to_jsonb((v_parts -> v_idx ->> 'door_qty')::numeric + 1));
  else
    v_parts := v_parts || jsonb_build_array(v_door);
  end if;

  v_room := v_target.room_name;
  if jsonb_array_length(v_parts) >= 2
     and position(lower(v_door ->> 'room_name') in lower(v_room)) = 0 then
    v_room := v_room || ', ' || (v_door ->> 'room_name');
  end if;

  update public.door_groups
  set door_qty = door_qty + 1,
      room_name = v_room,
      merged_from = case when jsonb_array_length(v_parts) >= 2 then v_parts else '[]'::jsonb end
  where id = v_target.id;

  return v_target.id;
end;
$$;

revoke all on function public.split_door(uuid, int, jsonb, uuid) from public, anon;
grant execute on function public.split_door(uuid, int, jsonb, uuid) to authenticated;
grant execute on function public.base_group_key(text) to authenticated;
grant execute on function public.hardware_signature(jsonb) to authenticated;

-- create_revision: as in migration 029, now also copying merged_from.
create or replace function public.create_revision(p_source_version_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_source public.project_versions;
  v_new_id uuid;
  v_next_no integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into v_source from public.project_versions where id = p_source_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;

  if not public.can_edit_project_content(v_source.project_id) then
    raise exception 'Only an estimator assigned to this project (or an admin) can start a new revision'
      using errcode = '42501';
  end if;

  perform public.assert_quote_open(v_source.quote_id);
  perform public.lock_project_versions(v_source.project_id);

  -- Re-read under the lock.
  select * into v_source from public.project_versions where id = p_source_version_id;
  if v_source.status not in ('approved', 'changes_requested') then
    raise exception 'Only an approved or changes-requested version can be revised (this one is "%")',
      v_source.status using errcode = '22023';
  end if;

  if exists (
    select 1 from public.project_versions
    where quote_id = v_source.quote_id and status in ('draft', 'submitted')
  ) then
    raise exception 'This quote already has a version in progress' using errcode = '22023';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_next_no
  from public.project_versions
  where quote_id = v_source.quote_id;

  insert into public.project_versions (project_id, quote_id, version_no, status, upload_id, markup_pct, created_by)
  values (v_source.project_id, v_source.quote_id, v_next_no, 'draft', v_source.upload_id, v_source.markup_pct, auth.uid())
  returning id into v_new_id;

  insert into public.door_groups (
    version_id, position, group_key, door_tag, room_name, classification, leaf, door_size,
    door_qty, matched_set_id, match_status, match_score, match_reason, pm_remarks, merged_from
  )
  select
    v_new_id, position, group_key, door_tag, room_name, classification, leaf, door_size,
    door_qty, matched_set_id, match_status, match_score, match_reason, pm_remarks, merged_from
  from public.door_groups
  where version_id = p_source_version_id;

  insert into public.quote_sheets (version_id, supplier_id, name, position)
  select v_new_id, supplier_id, name, position
  from public.quote_sheets
  where version_id = p_source_version_id;

  insert into public.project_lines (
    group_id, sheet_id, position, sku, description, qty_per_door, unit_price, origin, part_id, mhqt_remarks, review_flag,
    supplier_id
  )
  select
    ng.id, ns.id, l.position, l.sku, l.description, l.qty_per_door, l.unit_price, l.origin,
    l.part_id, l.mhqt_remarks, l.review_flag, l.supplier_id
  from public.project_lines l
  join public.door_groups og on og.id = l.group_id and og.version_id = p_source_version_id
  join public.door_groups ng on ng.version_id = v_new_id and ng.group_key = og.group_key
  join public.quote_sheets os on os.id = l.sheet_id
  join public.quote_sheets ns on ns.version_id = v_new_id and ns.supplier_id = os.supplier_id;

  perform set_config('app.version_transition', 'on', true);
  update public.project_versions set status = 'superseded' where id = v_source.id;
  perform set_config('app.version_transition', 'off', true);

  return v_new_id;
end;
$$;

-- unmerge_door_group: as in migration 029, but a part whose key another group
-- now uses (a door moved in from a group that still exists) comes back as
-- "<key>~<n>" instead of failing.
create or replace function public.unmerge_door_group(p_group uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group public.door_groups;
  v_parts jsonb;
  v_n int;
  v_first jsonb;
  v_part jsonb;
  v_new uuid;
  v_key text;
  v_k int;
  i int;
begin
  select * into v_group from public.door_groups where id = p_group;
  if not found then
    raise exception 'Door group not found' using errcode = 'P0002';
  end if;
  v_parts := v_group.merged_from;
  v_n := jsonb_array_length(v_parts);
  if v_n < 2 then
    raise exception 'This door group was not merged' using errcode = '22023';
  end if;

  -- Make room right after it for the groups it splits back into.
  update public.door_groups set position = position + (v_n - 1)
  where version_id = v_group.version_id and position > v_group.position;

  -- The first part keeps this group's id (its lines, comments) and key.
  v_first := v_parts -> 0;
  v_key := v_first ->> 'group_key';
  if exists (select 1 from public.door_groups
             where version_id = v_group.version_id and group_key = v_key and id <> p_group) then
    v_key := v_group.group_key;
  end if;
  update public.door_groups
  set group_key = v_key,
      room_name = v_first ->> 'room_name',
      door_qty = (v_first ->> 'door_qty')::numeric,
      door_tag = coalesce(v_first ->> 'door_tag', ''),
      merged_from = '[]'::jsonb
  where id = p_group;

  for i in 1 .. v_n - 1 loop
    v_part := v_parts -> i;
    v_key := v_part ->> 'group_key';
    v_k := 1;
    while exists (select 1 from public.door_groups where version_id = v_group.version_id and group_key = v_key) loop
      v_key := public.base_group_key(v_part ->> 'group_key') || '~' || v_k;
      v_k := v_k + 1;
    end loop;

    insert into public.door_groups
      (version_id, position, group_key, room_name, classification, leaf, door_size, door_qty,
       matched_set_id, match_status, match_score, match_reason, pm_remarks, door_tag)
    values
      (v_group.version_id, v_group.position + i, v_key, v_part ->> 'room_name',
       v_group.classification, v_group.leaf, v_group.door_size, (v_part ->> 'door_qty')::numeric,
       v_group.matched_set_id, v_group.match_status, v_group.match_score, v_group.match_reason,
       '', coalesce(v_part ->> 'door_tag', ''))
    returning id into v_new;

    -- Same hardware on every supplier sheet.
    insert into public.project_lines
      (group_id, position, sku, description, qty_per_door, unit_price, origin, part_id, mhqt_remarks, sheet_id, review_flag,
       supplier_id)
    select v_new, l.position, l.sku, l.description, l.qty_per_door, l.unit_price, l.origin, l.part_id,
           l.mhqt_remarks, l.sheet_id, l.review_flag, l.supplier_id
    from public.project_lines l
    where l.group_id = p_group;
  end loop;
end;
$$;
