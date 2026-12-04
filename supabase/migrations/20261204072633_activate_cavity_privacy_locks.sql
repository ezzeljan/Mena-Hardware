-- Cavity sliding doors keep their set's cavity lock: the parts to quote it with.
update public.parts p set active = true
from public.suppliers s
where s.id = p.supplier_id
  and ((s.name = 'OTHER' and p.sku = 'CAVSLIDPRIVLOCK') or (s.name = 'NOVAS' and p.sku = 'SL960SSS'))
  and not p.active;
