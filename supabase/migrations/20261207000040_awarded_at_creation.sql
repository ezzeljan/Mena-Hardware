-- A project can be created as Awarded (a job already won) before it has any
-- quote; the winning quote and supplier sheet are picked later on the project
-- page. Until a winner is picked, the project still takes new quotes and they
-- can still be deleted. Moving an existing project to Awarded still needs the
-- winner, as before.

create or replace function public.enforce_project_award()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_latest public.project_versions;
begin
  if new.stage = 'tender' then
    new.awarded_quote_id := null;
    new.awarded_supplier_id := null;
    return new;
  end if;

  -- Created as Awarded, winner to be picked later.
  if tg_op = 'INSERT' and new.awarded_quote_id is null and new.awarded_supplier_id is null then
    return new;
  end if;

  -- Awarded: check only when the stage or the winner changes (projects that
  -- were awarded before this migration keep working until they are changed).
  if tg_op = 'UPDATE'
     and old.stage = 'awarded'
     and new.awarded_quote_id is not distinct from old.awarded_quote_id
     and new.awarded_supplier_id is not distinct from old.awarded_supplier_id then
    return new;
  end if;

  if new.awarded_quote_id is null or new.awarded_supplier_id is null then
    raise exception 'Choose the winning quote and supplier sheet to award the project'
      using errcode = '22023';
  end if;

  if not exists (select 1 from public.hardware_quotes where id = new.awarded_quote_id and project_id = new.id) then
    raise exception 'The winning quote must belong to this project' using errcode = '22023';
  end if;

  select * into v_latest
  from public.project_versions
  where quote_id = new.awarded_quote_id
  order by version_no desc
  limit 1;

  if v_latest.id is null or v_latest.status <> 'approved' then
    raise exception 'Only an approved quote can win (its latest version must be approved)'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.quote_sheets
    where version_id = v_latest.id and supplier_id = new.awarded_supplier_id
  ) then
    raise exception 'The winning supplier must have a sheet in the approved version'
      using errcode = '22023';
  end if;

  return new;
end;
$function$;

-- New quotes while at Tender, or Awarded with no winner picked yet.
create or replace function public.enforce_quote_insert_tender()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if exists (
    select 1 from public.projects
    where id = new.project_id and stage = 'awarded' and awarded_quote_id is not null
  ) then
    raise exception 'The project is awarded; new builder quotes can only be added at Tender'
      using errcode = '42501';
  end if;
  new.builder_name := btrim(new.builder_name);
  return new;
end;
$function$;

create or replace function public.delete_quote(p_quote_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_quote public.hardware_quotes;
  v_won boolean;
  v_versions integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into v_quote from public.hardware_quotes where id = p_quote_id for update;
  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  if not public.can_edit_project_content(v_quote.project_id) then
    raise exception 'Only an estimator assigned to this project (or an admin) can delete its quotes'
      using errcode = '42501';
  end if;

  -- Locked once a winner is picked (an Awarded project without one still takes changes).
  select stage = 'awarded' and awarded_quote_id is not null into v_won
  from public.projects where id = v_quote.project_id;
  if v_won then
    raise exception 'The project has been awarded, so its quotes can no longer be deleted'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from public.project_versions
    where quote_id = p_quote_id and status = 'submitted'
  ) then
    raise exception 'A version of this quote is waiting for PM review. Delete it after the PM approves or requests changes.'
      using errcode = '22023';
  end if;

  select count(*) into v_versions from public.project_versions where quote_id = p_quote_id;

  perform public.log_project_activity(
    v_quote.project_id, null, 'quotation', 'quote_deleted',
    'deleted ' || v_quote.builder_name || '''s quote'
      || case when v_versions > 0 then ' (' || v_versions || ' version' || case when v_versions = 1 then '' else 's' end || ')' else '' end,
    jsonb_build_object('builder', v_quote.builder_name, 'versions', v_versions, 'quote_id', p_quote_id)
  );

  -- Versions, sheets, door groups, lines, comments and notifications cascade.
  delete from public.hardware_quotes where id = p_quote_id;
end;
$function$;
