-- Этап 1 / часть 3: RLS и строгие GRANT. ПРАВИЛО: любая новая функция в public
-- в следующих миграциях обязана сразу получать REVOKE ... FROM public, anon, authenticated.

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

alter table public.tenants              enable row level security;
alter table public.tenant_members       enable row level security;
alter table public.resources            enable row level security;
alter table public.services             enable row level security;
alter table public.working_hours        enable row level security;
alter table public.days_off             enable row level security;
alter table public.bookings             enable row level security;
alter table public.resource_occupancies enable row level security;
alter table public.payments             enable row level security;
alter table public.rate_limits          enable row level security;   -- без политик и грантов: только service_role

-- Владелец (authenticated) читает только свой tenant
create policy tenants_sel  on public.tenants for select to authenticated using (public.is_member(id));
create policy tenants_upd  on public.tenants for update to authenticated using (public.is_member(id)) with check (public.is_member(id));
create policy members_sel  on public.tenant_members for select to authenticated using (user_id = auth.uid());
create policy resources_all on public.resources     for all to authenticated using (public.is_member(tenant_id)) with check (public.is_member(tenant_id));
create policy services_all  on public.services      for all to authenticated using (public.is_member(tenant_id)) with check (public.is_member(tenant_id));
create policy hours_all     on public.working_hours for all to authenticated using (public.is_member(tenant_id)) with check (public.is_member(tenant_id));
create policy daysoff_all   on public.days_off      for all to authenticated using (public.is_member(tenant_id)) with check (public.is_member(tenant_id));
create policy bookings_sel  on public.bookings              for select to authenticated using (public.is_member(tenant_id));
create policy occ_sel       on public.resource_occupancies  for select to authenticated using (public.is_member(tenant_id));
create policy payments_sel  on public.payments              for select to authenticated using (public.is_member(tenant_id));

grant usage on schema public to anon, authenticated;

-- Чтение: без токена и ключа идемпотентности
grant select on public.tenants, public.tenant_members, public.resources, public.services,
                public.working_hours, public.days_off, public.resource_occupancies, public.payments
  to authenticated;
grant select (id, tenant_id, service_id, resource_id, customer_name, phone, car, service_name,
              price_cents, duration_minutes, buffer_minutes, starts_at, ends_at, status,
              is_demo, source, created_at, updated_at)
  on public.bookings to authenticated;

-- Запись настроек: только безопасные колонки (не tenant_id, не status, не slug)
grant update (name, description, phone, address, accent, timezone, slot_minutes, min_notice_minutes,
              cancel_before_hours, hero_path, logo_path) on public.tenants to authenticated;
grant insert, delete on public.resources, public.services, public.working_hours, public.days_off to authenticated;
grant insert (tenant_id, name, active, sort) on public.resources to authenticated;
grant update (name, active, sort) on public.resources to authenticated;
grant insert (tenant_id, name, price_cents, duration_minutes, buffer_minutes, active, sort) on public.services to authenticated;
grant update (name, price_cents, duration_minutes, buffer_minutes, active, sort) on public.services to authenticated;
grant update (open_time, close_time, closed) on public.working_hours to authenticated;
grant update (note) on public.days_off to authenticated;

-- Функции
grant execute on function public.public_studio(text), public.available_slots(text, uuid, date)
  to anon, authenticated;
grant execute on function public.is_member(uuid),
  public.owner_create_booking(uuid, uuid, timestamptz, uuid, text, text, text),
  public.owner_reschedule(uuid, timestamptz, uuid),
  public.owner_cancel_booking(uuid),
  public.owner_set_status(uuid, public.booking_status),
  public.owner_add_payment(uuid, public.payment_kind, int, text),
  public.owner_create_block(uuid, timestamptz, timestamptz, text),
  public.owner_delete_block(uuid)
  to authenticated;
-- create_booking, get_booking_by_token, cancel_booking_by_token, rate_limit_hit — только service_role (Edge Functions)
