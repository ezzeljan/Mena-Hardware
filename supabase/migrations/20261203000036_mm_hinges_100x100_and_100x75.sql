-- MM hinges are now just HINGES 100X100 and HINGES 100X75 (no 4BB / LEFT / RIGHT).
update public.parts set description = 'HINGES 100X100'
 where sku = 'MMHINGE' and description = 'HINGES 100X100 4BB BLACK';
update public.parts set description = 'HINGES 100X75'
 where sku = 'MMHINGE' and description = 'HINGES 100X75 4BB BLACK';
delete from public.parts
 where sku = 'MMHINGE' and description in ('HINGES 100X75 LEFT BLACK', 'HINGES 100X75 RIGHT BLACK')
   and not exists (select 1 from public.project_lines l where l.part_id = parts.id);
