-- A part number can now repeat (another supplier or size): when a line has
-- only its SKU, start from the cheapest active part with that number.
-- (Replaced by 20261204000039: price no longer picks parts.)
CREATE OR REPLACE FUNCTION public.supplier_equivalent_part(p_part_id uuid, p_sku text, p_supplier_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with src as (
    select p.id, p.folder_id, p.supplier_id, s.is_owner_supplied
    from public.parts p
    join public.suppliers s on s.id = p.supplier_id
    where (p_part_id is not null and p.id = p_part_id)
       or (p_part_id is null and upper(btrim(p.sku)) = upper(btrim(coalesce(p_sku, ''))))
    order by p.active desc, p.unit_cost asc nulls last, p.created_at, p.id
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
    case when (select count(*) from candidates) = 1 then (select id from candidates) end
  );
$function$;
