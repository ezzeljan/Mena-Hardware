-- The parts sheets list some part numbers more than once with different
-- descriptions (HW - OSM: MMHINGE x4, MMDOORSTOP x6). A part number may now
-- repeat as long as the description differs.
alter table public.parts drop constraint parts_sku_key;
alter table public.parts add constraint parts_sku_description_key unique (sku, description);
create index if not exists idx_parts_sku on public.parts (sku);

insert into public.parts (sku, supplier_id, description, unit_cost, active, folder_id, legend)
select src.sku, src.supplier_id, v.description, 4, true, src.folder_id, src.legend
from (values
  ('MMHINGE', 'HINGES 100X75 4BB BLACK'),
  ('MMHINGE', 'HINGES 100X75 LEFT BLACK'),
  ('MMHINGE', 'HINGES 100X75 RIGHT BLACK'),
  ('MMDOORSTOP', '280 DOOR STOP FLOOR MOUNT 40MM HEIGHT'),
  ('MMDOORSTOP', '250 DOOR STOP FLOOR MOUNT 46MM HEIGHT'),
  ('MMDOORSTOP', 'DOOR STOP WALL MOUNT 75MM PROJECTION'),
  ('MMDOORSTOP', '550 DOOR STOP WALL MOUNT 75MM PROJECTION')
) v(sku, description)
join public.parts src on src.sku = v.sku;
