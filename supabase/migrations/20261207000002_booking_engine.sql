-- Этап 1 / часть 2: движок записи. Всё атомарно внутри одной транзакции функции.

create function public.start_allowed(p_tenant uuid, p_ts timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare t public.tenants; wh public.working_hours; v_local timestamp; v_min int;
begin
  select * into t from public.tenants where id = p_tenant;
  if not found then return false; end if;
  v_local := p_ts at time zone t.timezone;
  select * into wh from public.working_hours
   where tenant_id = p_tenant and weekday = extract(isodow from v_local)::int - 1;
  if not found or wh.closed then return false; end if;
  if exists (select 1 from public.days_off d where d.tenant_id = p_tenant and d.day = v_local::date) then
    return false;
  end if;
  if v_local::time < wh.open_time or v_local::time >= wh.close_time then return false; end if;
  v_min := (extract(epoch from (v_local::time - wh.open_time)) / 60)::int;
  return v_min % t.slot_minutes = 0 and extract(second from v_local) = 0;
end $$;

create function public._booking_json(b public.bookings) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', b.id, 'status', b.status, 'service_name', b.service_name,
    'price_cents', b.price_cents, 'duration_minutes', b.duration_minutes,
    'starts_at', b.starts_at, 'ends_at', b.ends_at, 'resource_id', b.resource_id,
    'customer_name', b.customer_name, 'phone', b.phone, 'car', b.car, 'is_demo', b.is_demo);
$$;

-- Внутренняя функция: подбирает подходящий ресурс и создаёт запись + занятость.
create function public._place_booking(
  p_tenant uuid, p_service_id uuid, p_starts_at timestamptz, p_resource_id uuid,
  p_name text, p_phone text, p_car text, p_key text, p_token_hash text,
  p_source text, p_enforce_notice boolean
) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare t public.tenants; s public.services; r record; b public.bookings;
        v_end timestamptz; v_period tstzrange; v_placed boolean := false;
begin
  select * into t from public.tenants where id = p_tenant;
  select * into s from public.services where id = p_service_id and tenant_id = p_tenant and active;
  if not found then raise exception 'service_not_found'; end if;
  if p_resource_id is not null and not exists
     (select 1 from public.resources where id = p_resource_id and tenant_id = p_tenant and active) then
    raise exception 'resource_not_found';
  end if;
  if not public.start_allowed(p_tenant, p_starts_at) then raise exception 'slot_not_allowed'; end if;
  if p_enforce_notice and p_starts_at < now() + make_interval(mins => t.min_notice_minutes) then
    raise exception 'slot_not_allowed';
  end if;

  v_end := p_starts_at + make_interval(mins => s.duration_minutes);
  v_period := tstzrange(p_starts_at, v_end + make_interval(mins => s.buffer_minutes), '[)');

  for r in select id from public.resources
            where tenant_id = p_tenant and active and (p_resource_id is null or id = p_resource_id)
            order by sort, name loop
    begin
      insert into public.bookings (tenant_id, service_id, resource_id, customer_name, phone, car,
        service_name, price_cents, duration_minutes, buffer_minutes, starts_at, ends_at,
        is_demo, source, access_token_hash, idempotency_key)
      values (p_tenant, s.id, r.id, p_name, p_phone, p_car,
        s.name, s.price_cents, s.duration_minutes, s.buffer_minutes, p_starts_at, v_end,
        t.status = 'preview', p_source, p_token_hash, p_key)
      returning * into b;
      insert into public.resource_occupancies (tenant_id, resource_id, kind, booking_id, period)
      values (p_tenant, r.id, 'booking', b.id, v_period);
      v_placed := true;
      exit;
    exception when exclusion_violation then
      null; -- подтранзакция откатена, пробуем следующий ресурс
    end;
  end loop;

  if not v_placed then raise exception 'slot_taken'; end if;
  return b;
end $$;

-- Публично (через Edge Function с service_role): создание записи клиентом.
-- Токен генерирует клиент, на сервер приходит только sha256-hex. Повтор с тем же ключом
-- и тем же токеном возвращает ту же запись.
create function public.create_booking(
  p_slug text, p_service_id uuid, p_starts_at timestamptz,
  p_name text, p_phone text, p_car text, p_idempotency_key text, p_token_hash text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tenants; b public.bookings;
begin
  select * into t from public.tenants where slug = p_slug;
  if not found then raise exception 'studio_not_found'; end if;
  if coalesce(length(p_idempotency_key), 0) < 16 or coalesce(length(p_token_hash), 0) <> 64 then
    raise exception 'bad_request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(t.id::text || ':' || p_idempotency_key, 0));
  select * into b from public.bookings where tenant_id = t.id and idempotency_key = p_idempotency_key;
  if found then
    if b.access_token_hash is distinct from p_token_hash then raise exception 'idempotency_conflict'; end if;
    return public._booking_json(b) || jsonb_build_object('replayed', true);
  end if;
  b := public._place_booking(t.id, p_service_id, p_starts_at, null,
        btrim(p_name), btrim(p_phone), btrim(p_car), p_idempotency_key, p_token_hash, 'client', true);
  return public._booking_json(b) || jsonb_build_object('replayed', false);
end $$;

create function public.get_booking_by_token(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b public.bookings; t public.tenants;
begin
  select * into b from public.bookings where access_token_hash = p_token_hash;
  if not found then raise exception 'booking_not_found'; end if;
  select * into t from public.tenants where id = b.tenant_id;
  return public._booking_json(b) || jsonb_build_object(
    'studio_name', t.name, 'studio_slug', t.slug, 'address', t.address, 'studio_phone', t.phone,
    'timezone', t.timezone, 'cancel_before_hours', t.cancel_before_hours,
    'can_cancel', b.status = 'booked' and b.starts_at - make_interval(hours => t.cancel_before_hours) >= now());
end $$;

create function public.cancel_booking_by_token(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings; t public.tenants;
begin
  select * into b from public.bookings where access_token_hash = p_token_hash for update;
  if not found then raise exception 'booking_not_found'; end if;
  if b.status = 'cancelled' then return public._booking_json(b); end if;   -- идемпотентно
  if b.status <> 'booked' then raise exception 'cannot_cancel'; end if;
  select * into t from public.tenants where id = b.tenant_id;
  if b.starts_at - make_interval(hours => t.cancel_before_hours) < now() then
    raise exception 'cancel_window_closed';
  end if;
  delete from public.resource_occupancies where booking_id = b.id;
  update public.bookings set status = 'cancelled', updated_at = now() where id = b.id returning * into b;
  return public._booking_json(b);
end $$;

-- Публично: сетка слотов дня. Занятое помечено available=false.
create function public.available_slots(p_slug text, p_service_id uuid, p_day date)
returns table (starts_at timestamptz, available boolean)
language plpgsql stable security definer set search_path = public as $$
declare t public.tenants; s public.services; wh public.working_hours; cur timestamp; v_close timestamp;
        v_start timestamptz;
begin
  select * into t from public.tenants where slug = p_slug;
  if not found then raise exception 'studio_not_found'; end if;
  select * into s from public.services where id = p_service_id and tenant_id = t.id and active;
  if not found then raise exception 'service_not_found'; end if;
  select * into wh from public.working_hours
   where tenant_id = t.id and weekday = extract(isodow from p_day)::int - 1;
  if not found or wh.closed
     or exists (select 1 from public.days_off d where d.tenant_id = t.id and d.day = p_day) then
    return;
  end if;
  cur := p_day + wh.open_time;
  v_close := p_day + wh.close_time;
  while cur < v_close loop
    v_start := cur at time zone t.timezone;
    starts_at := v_start;
    available := v_start >= now() + make_interval(mins => t.min_notice_minutes)
      and exists (
        select 1 from public.resources r
         where r.tenant_id = t.id and r.active
           and not exists (
             select 1 from public.resource_occupancies o
              where o.resource_id = r.id
                and o.period && tstzrange(v_start,
                      v_start + make_interval(mins => s.duration_minutes + s.buffer_minutes), '[)')));
    return next;
    cur := cur + make_interval(mins => t.slot_minutes);
  end loop;
end $$;

create function public.public_studio(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slug', t.slug, 'name', t.name, 'description', t.description, 'status', t.status,
    'timezone', t.timezone, 'phone', t.phone, 'address', t.address, 'accent', t.accent,
    'cancel_before_hours', t.cancel_before_hours, 'hero_path', t.hero_path, 'logo_path', t.logo_path,
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name,
        'price_cents', s.price_cents, 'duration_minutes', s.duration_minutes) order by s.sort, s.name)
        from public.services s where s.tenant_id = t.id and s.active), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', w.weekday, 'open', w.open_time,
        'close', w.close_time, 'closed', w.closed) order by w.weekday)
        from public.working_hours w where w.tenant_id = t.id), '[]'::jsonb),
    'days_off', coalesce((select jsonb_agg(d.day order by d.day)
        from public.days_off d where d.tenant_id = t.id and d.day >= current_date - 1), '[]'::jsonb))
  from public.tenants t where t.slug = p_slug;
$$;

-- ===== Функции владельца: tenant берётся из членства (auth.uid()), не от клиента =====

create function public._lock_owned_booking(p_id uuid) returns public.bookings
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id for update;
  if not found or not public.is_member(b.tenant_id) then raise exception 'forbidden'; end if;
  return b;
end $$;

create function public.owner_create_booking(
  p_tenant_id uuid, p_service_id uuid, p_starts_at timestamptz, p_resource_id uuid,
  p_name text, p_phone text, p_car text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if not public.is_member(p_tenant_id) then raise exception 'forbidden'; end if;
  b := public._place_booking(p_tenant_id, p_service_id, p_starts_at, p_resource_id,
        btrim(p_name), btrim(p_phone), btrim(p_car), null, null, 'owner', false);
  return public._booking_json(b);
end $$;

-- Перенос: UPDATE той же строки занятости. Любая ошибка откатывает всё, исходная бронь цела.
create function public.owner_reschedule(p_booking_id uuid, p_starts_at timestamptz, p_resource_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.bookings; v_res uuid; v_period tstzrange;
begin
  b := public._lock_owned_booking(p_booking_id);
  if b.status <> 'booked' then raise exception 'not_reschedulable'; end if;
  if not public.start_allowed(b.tenant_id, p_starts_at) then raise exception 'slot_not_allowed'; end if;
  v_res := coalesce(p_resource_id, b.resource_id);
  if not exists (select 1 from public.resources where id = v_res and tenant_id = b.tenant_id and active) then
    raise exception 'resource_not_found';
  end if;
  v_period := tstzrange(p_starts_at, p_starts_at + make_interval(mins => b.duration_minutes + b.buffer_minutes), '[)');
  begin
    update public.resource_occupancies set resource_id = v_res, period = v_period where booking_id = b.id;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  update public.bookings
     set resource_id = v_res, starts_at = p_starts_at,
         ends_at = p_starts_at + make_interval(mins => b.duration_minutes), updated_at = now()
   where id = b.id returning * into b;
  return public._booking_json(b);
end $$;

create function public.owner_cancel_booking(p_booking_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  b := public._lock_owned_booking(p_booking_id);
  if b.status = 'cancelled' then return public._booking_json(b); end if;
  if b.status = 'done' then raise exception 'cannot_cancel'; end if;
  delete from public.resource_occupancies where booking_id = b.id;
  update public.bookings set status = 'cancelled', updated_at = now() where id = b.id returning * into b;
  return public._booking_json(b);
end $$;

create function public.owner_set_status(p_booking_id uuid, p_status public.booking_status) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  b := public._lock_owned_booking(p_booking_id);
  if p_status = b.status then return public._booking_json(b); end if;
  if not ((b.status = 'booked' and p_status in ('arrived', 'done'))
       or (b.status = 'arrived' and p_status = 'done')) then
    raise exception 'bad_transition';
  end if;
  update public.bookings set status = p_status, updated_at = now() where id = b.id returning * into b;
  return public._booking_json(b);
end $$;

create function public.owner_add_payment(p_booking_id uuid, p_kind public.payment_kind, p_amount_cents int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.bookings; v_paid bigint; v_refunded bigint;
begin
  b := public._lock_owned_booking(p_booking_id);
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'bad_amount'; end if;
  if p_kind = 'payment' and b.status = 'cancelled' then raise exception 'booking_cancelled'; end if;
  select coalesce(sum(amount_cents) filter (where kind = 'payment'), 0),
         coalesce(sum(amount_cents) filter (where kind = 'refund'), 0)
    into v_paid, v_refunded from public.payments where booking_id = b.id;
  if p_kind = 'refund' and p_amount_cents > v_paid - v_refunded then raise exception 'refund_exceeds_paid'; end if;
  insert into public.payments (tenant_id, booking_id, kind, amount_cents, note)
  values (b.tenant_id, b.id, p_kind, p_amount_cents, p_note);
  if p_kind = 'payment' then v_paid := v_paid + p_amount_cents; else v_refunded := v_refunded + p_amount_cents; end if;
  return jsonb_build_object('paid_cents', v_paid, 'refunded_cents', v_refunded, 'net_cents', v_paid - v_refunded);
end $$;

create function public.owner_create_block(p_resource_id uuid, p_from timestamptz, p_to timestamptz, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_id uuid;
begin
  select tenant_id into v_tenant from public.resources where id = p_resource_id;
  if not found or not public.is_member(v_tenant) then raise exception 'forbidden'; end if;
  if p_to <= p_from then raise exception 'bad_request'; end if;
  begin
    insert into public.resource_occupancies (tenant_id, resource_id, kind, period, reason)
    values (v_tenant, p_resource_id, 'block', tstzrange(p_from, p_to, '[)'), p_reason) returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  return v_id;
end $$;

create function public.owner_delete_block(p_block_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.resource_occupancies where id = p_block_id and kind = 'block';
  if not found or not public.is_member(v_tenant) then raise exception 'forbidden'; end if;
  delete from public.resource_occupancies where id = p_block_id;
end $$;
