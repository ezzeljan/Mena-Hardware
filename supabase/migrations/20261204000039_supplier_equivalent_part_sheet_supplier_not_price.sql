-- A quote sheet is one supplier's price for the job (suppliers are compared
-- by sheet total), so a new sheet takes the new supplier's own part; price
-- never picks between parts.
create or replace function public.supplier_equivalent_part(p_part_id uuid, p_sku text, p_supplier_id uuid)
 returns uuid
 language sql
 stable
 set search_path to 'public'
as $function$
  with src as (
    select p.id, p.sku, p.folder_id, p.supplier_id, s.is_owner_supplied
    from public.parts p
    join public.suppliers s on s.id = p.supplier_id
    where (p_part_id is not null and p.id = p_part_id)
       or (p_part_id is null and upper(btrim(p.sku)) = upper(btrim(coalesce(p_sku, ''))))
    -- A bare SKU: the new supplier's own part with it first.
    order by (p.supplier_id = p_supplier_id) desc, p.active desc, p.created_at, p.id
    limit 1
  ),
  preferred as (
    select tp.part_id
    from src
    join public.generic_item_parts sp on sp.part_id = src.id and sp.supplier_id = src.supplier_id
    join public.generic_item_parts tp on tp.generic_id = sp.generic_id and tp.supplier_id = p_supplier_id
    join public.parts t on t.id = tp.part_id and t.active
    where not src.is_owner_supplied and src.supplier_id <> p_supplier_id
    limit 1
  ),
  same_sku as (
    -- The new supplier sells the same part number.
    select p.id
    from public.parts p, src
    where not src.is_owner_supplied
      and src.supplier_id <> p_supplier_id
      and p.supplier_id = p_supplier_id
      and p.active
      and upper(btrim(p.sku)) = upper(btrim(src.sku))
    order by p.created_at, p.id
    limit 1
  ),
  candidates as (
    select p.id
    from public.parts p, src
    where src.folder_id is not null
      and not src.is_owner_supplied
      and src.supplier_id <> p_supplier_id
      and p.folder_id = src.folder_id
      and p.supplier_id = p_supplier_id
      and p.active
  )
  select coalesce(
    (select part_id from preferred),
    (select id from same_sku),
    case when (select count(*) from candidates) = 1 then (select id from candidates) end
  );
$function$;
