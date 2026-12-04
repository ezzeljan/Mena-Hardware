-- The same part number and description may appear under different suppliers
-- (the workbook lists some parts on two supplier sheets).
alter table public.parts drop constraint parts_sku_description_key;
alter table public.parts add constraint parts_supplier_sku_description_key unique (supplier_id, sku, description);

insert into public.parts (sku, supplier_id, description, unit_cost, active, folder_id, legend)
select src.sku, sup.id, v.description, v.price, true, src.folder_id, src.legend
from (values
  ('NHBWSLDDS', 'NOVAS - ACCESS', '12X12 BLACK LDDS 1X2000,2X2750', 30.75),
  ('SP8530-353SC', 'NOVAS - ACCESS', 'LOCKWOOD 8530 SERIES BEVELLED LATCH STRIKE PLATE SATIN CHROME', 37.527),
  ('8530-305SC', 'NOVAS - ACCESS', 'LOCKWOOD 8530 SERIES DOUBLE BEVELLED LATCH 60MM FIRE RATED SATIN CHROME', 90.951)
) v(sku, supplier, description, price)
join public.suppliers sup on sup.name = v.supplier
join public.parts src on src.sku = v.sku;
