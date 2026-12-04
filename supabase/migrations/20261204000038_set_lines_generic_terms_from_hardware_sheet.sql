-- Standard sets name generic items, with the HARDWARE sheet's own terms. The
-- set lines that still carried a part number become generic items (code and
-- description as on the HARDWARE sheet); an import turns each into a library
-- part (default below, then the door rules: hinge size, bathroom, ...).

-- The BATHROOM set's line back to the HARDWARE sheet's term.
update public.standard_set_lines
set sku = 'MMHINGELIFTOFF', description = 'LIFT OFF HINGE WITH SCREWS'
where sku = 'MMHINGELOFF';

with terms(code, description, folder, def_sku, def_desc) as (values
  ('MMHINGE', 'HINGES', 'Hinges', 'MMHINGE', 'HINGES 100X100'),
  ('MMHINGELIFTOFF', 'LIFT OFF HINGE WITH SCREWS', 'Hinges', 'MMHINGELOFF', 'LIFT OFF 100X75X2.5 LOL HINGE 304 WITH SCREWS'),
  ('MMDOORSTOP', 'DOOR STOP', 'Door stops', 'MMDOORSTOP', '290 DOOR STOP FLOOR MOUNT 25MM HEIGHT'),
  ('MMFDMTGSEAL', 'FIRE DOOR MEETING SEAL', 'Seals', 'MMFDMTGSEAL', 'FIRE DOOR MEETING SEAL'),
  ('MMDPULLH', 'D PULL HANDLE', 'Pulls, push & kick plates', 'MMDPULLH', '61002 D PULL 16MM X 150MM'),
  ('N1ACUTKEY', 'N1A CUT KEY', 'Cylinders & keys', 'N1ACUTKEY', 'N1A CUT KEY'),
  ('MM', 'DOOR GRILLE', 'Viewers & grilles', 'DOOR GRILLE 300x300', 'DOOR GRILLE 300x300'),
  ('MMSLIDTRACK', 'SLIDING DOOR TRACK', 'Cavity sliding', 'MMSLIDTRACK', 'SLIDING DOOR TRACK'),
  ('BYOFSH', 'FSH HIGH SECURITY MONITORED ELECTRIC STRIKE', 'Electronic & security (by others)', '**ELECTRIC STRIKE', 'BY SECURITY'),
  ('BYOELECTROMAGDH', 'FSH ELECTRO MAGNETIC DOOR HOLDER WALL MOUNTED', 'Electronic & security (by others)', null, null)
),
ins as (
  insert into public.generic_items (code, description, folder_id, active)
  select t.code, t.description, f.id, true
  from terms t left join public.part_folders f on f.name = t.folder
  where not exists (select 1 from public.generic_items g where g.code = t.code)
  returning id, code
),
items as (
  select id, code from ins
  union all select g.id, g.code from public.generic_items g join terms t on t.code = g.code
),
link as (
  update public.standard_set_lines l set generic_id = i.id
  from items i where l.generic_id is null and l.sku = i.code
  returning l.id
)
insert into public.generic_item_parts (generic_id, supplier_id, part_id)
select i.id, p.supplier_id, p.id
from terms t
join items i on i.code = t.code
join public.parts p on p.sku = t.def_sku and p.description = t.def_desc and p.active
on conflict (generic_id, supplier_id) do nothing;
