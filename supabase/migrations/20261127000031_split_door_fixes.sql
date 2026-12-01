-- =============================================================================
-- Migration: 20261127000031_split_door_fixes.sql
--
-- Fixes from the review of migrations 029 / 030 (signatures and grants unchanged):
--   - split_door locks the group (and the target) it changes, so two splits
--     at once can't take a group below one door
--   - split_door: when a door's part of a merged group is gone, its room
--     leaves the group's name too ("Office, Store, Lab" -> "Office, Lab")
--   - doors match ignoring spaces, tabs, line breaks and non-breaking spaces
--     at either end (trim_ws), as the grid does
--   - add_quote_sheet / write_quotation_content: a line's chosen
--     manufacturer follows the part it swaps to on the new sheet
-- =============================================================================

-- Text without spaces, tabs, line breaks or non-breaking spaces at either end
-- (the grid's hardwareSignature trims the same characters).
create or replace function public.trim_ws(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(coalesce(p, ''), E' \t\r\n\f' || chr(11) || chr(160))
$$;

grant execute on function public.trim_ws(text) to authenticated;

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
             upper(public.trim_ws(l ->> 'sku')),
             lower(public.trim_ws(l ->> 'description')),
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
  select * into v_group from public.door_groups where id = p_group for update;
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
    select * into v_target from public.door_groups where id = p_target for update;
    if not found or v_target.version_id <> v_group.version_id then
      raise exception 'The group to move the door to is not in this version' using errcode = '22023';
    end if;
    if v_target.id = v_group.id then
      raise exception 'The door is already in that group' using errcode = '22023';
    end if;
    if lower(public.trim_ws(v_target.door_size)) <> lower(public.trim_ws(v_group.door_size))
       or lower(public.trim_ws(v_target.leaf)) <> lower(public.trim_ws(v_group.leaf))
       or lower(public.trim_ws(v_target.classification)) <> lower(public.trim_ws(v_group.classification)) then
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
      -- Its part is gone (its last door left): its room leaves the group's
      -- name too, unless another part has the same room.
      update public.door_groups
      set door_qty = door_qty - 1,
          merged_from = v_left,
          room_name = case
            when jsonb_array_length(v_left) < jsonb_array_length(v_parts)
                 and not exists (select 1 from jsonb_array_elements(v_left) p
                                 where lower(public.trim_ws(p ->> 'room_name')) = lower(public.trim_ws(v_part ->> 'room_name')))
            then coalesce(nullif(public.trim_ws(array_to_string(array(
                   select t from unnest(string_to_array(room_name, ',')) with ordinality as u(t, o)
                   where lower(public.trim_ws(t)) <> lower(public.trim_ws(v_part ->> 'room_name'))
                   order by o), ',')), ''), room_name)
            else room_name end
      where id = v_group.id;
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

create or replace function public.add_quote_sheet(
  p_version_id uuid,
  p_supplier_id uuid,
  p_name text default null,
  p_source_sheet_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_version public.project_versions;
  v_source uuid := p_source_sheet_id;
  v_name text;
  v_sheet_id uuid;
  v_position integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into v_version from public.project_versions where id = p_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;

  if not public.can_edit_project_content(v_version.project_id) then
    raise exception 'Only an estimator assigned to this project (or an admin) can add supplier sheets'
      using errcode = '42501';
  end if;

  if v_version.status <> 'draft' then
    raise exception 'Supplier sheets can only be added to a draft (this version is "%")', v_version.status
      using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(p_name), ''), name) into v_name from public.suppliers where id = p_supplier_id;
  if v_name is null then
    raise exception 'Supplier not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.quote_sheets where version_id = p_version_id and supplier_id = p_supplier_id) then
    raise exception 'This quote already has a sheet for that supplier' using errcode = '23505';
  end if;

  if v_source is null then
    select id into v_source from public.quote_sheets
    where version_id = p_version_id order by position, created_at limit 1;
  elsif not exists (select 1 from public.quote_sheets where id = v_source and version_id = p_version_id) then
    raise exception 'The sheet to copy from is not in this version' using errcode = '22023';
  end if;

  select coalesce(max(position), -1) + 1 into v_position
  from public.quote_sheets where version_id = p_version_id;

  insert into public.quote_sheets (version_id, supplier_id, name, position)
  values (p_version_id, p_supplier_id, v_name, v_position)
  returning id into v_sheet_id;

  -- Same door groups as the source sheet; each part swaps to the new
  -- supplier's part in the same folder when there is exactly one. The rest
  -- are copied as they are (the grid flags other suppliers' parts).
  insert into public.project_lines (
    group_id, sheet_id, position, sku, description, qty_per_door, unit_price, origin, part_id, mhqt_remarks, review_flag,
    supplier_id
  )
  select
    l.group_id, v_sheet_id, l.position,
    coalesce(sw.sku, l.sku),
    coalesce(sw.description, l.description),
    l.qty_per_door,
    case when sw.id is not null then sw.unit_cost else l.unit_price end,
    case when sw.id is not null and l.origin = 'set' then 'edited'::public.line_origin else l.origin end,
    coalesce(sw.id, l.part_id),
    l.mhqt_remarks,
    l.review_flag,
    -- A chosen manufacturer follows the part it swapped to.
    case when sw.id is not null and l.supplier_id is not null then sw.supplier_id else l.supplier_id end
  from public.project_lines l
  left join public.parts sw on sw.id = public.supplier_equivalent_part(l.part_id, l.sku, p_supplier_id)
  where l.sheet_id = v_source;

  return v_sheet_id;
end;
$$;

create or replace function public.write_quotation_content(
  p_version_id uuid,
  p_upload_id uuid,
  p_doors jsonb,
  p_groups jsonb,
  p_carry jsonb default '[]'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group jsonb;
  v_group_id uuid;
  v_carried uuid;
begin
  insert into public.quotation_doors (
    upload_id, door_ref, room_name, classification, leaf, door_size, qty, source_row
  )
  select
    p_upload_id, coalesce(d.door_ref, ''), d.room_name, coalesce(d.classification, ''),
    coalesce(d.leaf, ''), coalesce(d.door_size, ''), d.qty, d.source_row
  from jsonb_to_recordset(coalesce(p_doors, '[]'::jsonb)) as d(
    door_ref text, room_name text, classification text, leaf text, door_size text,
    qty numeric, source_row integer
  );

  for v_group in select value from jsonb_array_elements(p_groups) loop
    insert into public.door_groups (
      version_id, position, group_key, door_tag, room_name, classification, leaf, door_size,
      door_qty, matched_set_id, match_status, match_score, match_reason, pm_remarks
    )
    values (
      p_version_id,
      (v_group->>'position')::integer,
      v_group->>'group_key',
      coalesce(v_group->>'door_tag', ''),
      v_group->>'room_name',
      coalesce(v_group->>'classification', ''),
      coalesce(v_group->>'leaf', ''),
      coalesce(v_group->>'door_size', ''),
      (v_group->>'door_qty')::numeric,
      nullif(v_group->>'matched_set_id', '')::uuid,
      coalesce(v_group->>'match_status', 'unmatched')::public.match_status,
      (v_group->>'match_score')::numeric,
      coalesce(v_group->>'match_reason', ''),
      coalesce(v_group->>'pm_remarks', '')
    )
    returning id into v_group_id;

    -- What the quotation said about the group (one row per upload and group).
    if v_group ? 'quote_info' then
      insert into public.quotation_group_info (upload_id, group_key, info)
      values (p_upload_id, v_group->>'group_key', coalesce(v_group->'quote_info', '{}'::jsonb))
      on conflict (upload_id, group_key) do update set info = excluded.info;
    end if;

    v_carried := nullif(v_group->>'carried_from_group_id', '')::uuid;

    if v_carried is not null then
      insert into public.project_lines (
        group_id, sheet_id, position, sku, description, qty_per_door, unit_price, origin,
        part_id, mhqt_remarks, review_flag, supplier_id
      )
      select
        v_group_id, s.id, c.position, c.sku, c.description, c.qty_per_door, c.unit_price,
        c.origin, c.part_id, coalesce(c.mhqt_remarks, ''), coalesce(c.review_flag, ''), c.line_supplier_id
      from jsonb_to_recordset(coalesce(p_carry, '[]'::jsonb)) as c(
        base_group_id uuid, supplier_id uuid, position integer, sku text, description text,
        qty_per_door numeric, unit_price numeric, origin public.line_origin, part_id uuid,
        mhqt_remarks text, review_flag text, line_supplier_id uuid
      )
      join public.quote_sheets s on s.version_id = p_version_id and s.supplier_id = c.supplier_id
      where c.base_group_id = v_carried;
    else
      insert into public.project_lines (
        group_id, sheet_id, position, sku, description, qty_per_door, unit_price, origin,
        part_id, mhqt_remarks, review_flag, supplier_id
      )
      select
        v_group_id, s.id, l.position,
        coalesce(sw.sku, l.sku),
        coalesce(sw.description, l.description),
        l.qty_per_door,
        case when sw.id is not null then sw.unit_cost else l.unit_price end,
        case when sw.id is not null and coalesce(l.origin, 'set') = 'set' then 'edited'::public.line_origin
             else coalesce(l.origin, 'set')::public.line_origin end,
        coalesce(sw.id, l.part_id),
        coalesce(l.mhqt_remarks, ''),
        coalesce(l.review_flag, ''),
        -- A chosen manufacturer follows the part it swapped to.
        case when sw.id is not null and l.supplier_id is not null then sw.supplier_id else l.supplier_id end
      from public.quote_sheets s
      cross join jsonb_to_recordset(coalesce(v_group->'lines', '[]'::jsonb)) as l(
        position integer, sku text, description text, qty_per_door numeric,
        unit_price numeric, origin text, part_id uuid, mhqt_remarks text, review_flag text,
        supplier_id uuid
      )
      left join public.parts sw on sw.id = public.supplier_equivalent_part(l.part_id, l.sku, s.supplier_id)
      where s.version_id = p_version_id;
    end if;
  end loop;
end;
$$;
