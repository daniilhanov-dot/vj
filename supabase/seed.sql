-- ДЕМО-ДАННЫЕ. Это образцы (status = 'preview'), не реальные бизнесы.
-- Первый: GRAPHITE Detailing — ЗАМЕНИТЕ значения данными из вашего IMPLEMENTATION-PLAN, когда пришлёте его.
-- Второй: явно другой по профилю, часовому поясу, акценту и шагу слотов — для проверки изоляции.
-- Цены в копейках.

insert into public.tenants (id, slug, name, description, status, timezone, phone, address, accent,
                            slot_minutes, min_notice_minutes, cancel_before_hours) values
 ('11111111-1111-4111-8111-111111111111', 'graphite', 'GRAPHITE Detailing',
  'Студия детейлинга: мойка, полировка, керамика, химчистка.', 'preview', 'Europe/Moscow',
  '+7 000 000-00-01', 'Адрес образца, 1', '#4690FF', 30, 60, 24),
 ('22222222-2222-4222-8222-222222222222', 'garage-nord', 'Гараж Север',
  'Автосервис: масло, диагностика, шиномонтаж, ГРМ.', 'preview', 'Asia/Yekaterinburg',
  '+7 000 000-00-02', 'Адрес образца, 2', '#FFB020', 60, 120, 12);

insert into public.resources (tenant_id, name, sort)
select t.id, r.name, r.sort from public.tenants t,
  (values ('Бокс 1', 1), ('Бокс 2', 2)) as r(name, sort) where t.slug = 'graphite';
insert into public.resources (tenant_id, name, sort)
select t.id, r.name, r.sort from public.tenants t,
  (values ('Подъёмник 1', 1), ('Подъёмник 2', 2), ('Яма', 3)) as r(name, sort) where t.slug = 'garage-nord';

insert into public.services (tenant_id, name, price_cents, duration_minutes, buffer_minutes, sort)
select t.id, s.name, s.price, s.dur, s.buf, s.sort from public.tenants t,
  (values ('Комплексная мойка',     350000,   90,  30, 1),
          ('Химчистка салона',      800000,  240,  60, 2),
          ('Полировка кузова',     1500000,  480,  60, 3),
          ('Керамика (2 дня)',     4500000, 2880, 120, 4)) as s(name, price, dur, buf, sort)
where t.slug = 'graphite';
insert into public.services (tenant_id, name, price_cents, duration_minutes, buffer_minutes, sort)
select t.id, s.name, s.price, s.dur, s.buf, s.sort from public.tenants t,
  (values ('Замена масла',          250000,  60, 0, 1),
          ('Диагностика ходовой',   180000,  60, 0, 2),
          ('Шиномонтаж',            300000, 120, 0, 3),
          ('Замена ГРМ',           1200000, 480, 60, 4)) as s(name, price, dur, buf, sort)
where t.slug = 'garage-nord';

-- graphite: пн–сб 10:00–20:00, вс выходной
insert into public.working_hours (tenant_id, weekday, open_time, close_time, closed)
select t.id, d, '10:00', '20:00', d = 6 from public.tenants t, generate_series(0, 6) d where t.slug = 'graphite';
-- garage-nord: пн–пт 08:00–17:00, сб 09:00–14:00, вс выходной
insert into public.working_hours (tenant_id, weekday, open_time, close_time, closed)
select t.id, d, case when d = 5 then '09:00'::time else '08:00'::time end,
       case when d = 5 then '14:00'::time else '17:00'::time end, d = 6
from public.tenants t, generate_series(0, 6) d where t.slug = 'garage-nord';
