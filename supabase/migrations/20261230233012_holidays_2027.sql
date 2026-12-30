-- Calendario laboral de Madrid capital para años 2027 ya existentes.
-- BOCM Decreto 82/2026, BOCM 20261001-19 y resolución de fiestas
-- locales 20261214-29. Las fechas ya guardadas mantienen sus datos.
-- No modifica años inexistentes ni elimina datos de los usuarios.
insert into public.holidays (user_id, year, date, name, scope)
select y.user_id, y.year, h.date::date, h.name, h.scope
from public.years y
cross join (values
  ('2027-01-01', 'Año Nuevo', 'national'),
  ('2027-01-06', 'Epifanía del Señor', 'national'),
  ('2027-03-19', 'San José', 'regional'),
  ('2027-03-25', 'Jueves Santo', 'regional'),
  ('2027-03-26', 'Viernes Santo', 'national'),
  ('2027-05-01', 'Fiesta del Trabajo', 'national'),
  ('2027-05-15', 'San Isidro Labrador', 'local'),
  ('2027-08-16', 'Asunción de la Virgen (traslado)', 'national'),
  ('2027-10-12', 'Fiesta Nacional de España', 'national'),
  ('2027-11-01', 'Todos los Santos', 'national'),
  ('2027-11-09', 'Nuestra Señora de la Almudena', 'local'),
  ('2027-12-06', 'Día de la Constitución Española', 'national'),
  ('2027-12-08', 'Inmaculada Concepción', 'national'),
  ('2027-12-25', 'Natividad del Señor', 'national')
) as h(date, name, scope)
where y.year = 2027
on conflict (user_id, date) do nothing;
