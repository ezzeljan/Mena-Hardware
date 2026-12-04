-- The BATHROOM set's lift off hinge: the HW - OSM part (MMHINGELOFF), not the
-- old MMHINGELIFTOFF that isn't on the parts sheet.
-- (Undone by 20261204000038: set lines keep the HARDWARE sheet's generic term.)
update public.standard_set_lines l
set sku = p.sku, description = p.description, unit_price = p.unit_cost
from public.parts p
where l.sku = 'MMHINGELIFTOFF' and p.sku = 'MMHINGELOFF' and p.active;
