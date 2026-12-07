-- Этап 1 / часть 1: схема данных. Один проект, tenant_id везде, составные FK.
create extension if not exists btree_gist with schema extensions;

create type public.tenant_status  as enum ('preview', 'live');
create type public.booking_status as enum ('booked', 'arrived', 'done', 'cancelled');
create type public.occupancy_kind as enum ('booking', 'block');
create type public.payment_kind   as enum ('payment', 'refund');

create function public.is_valid_tz(p text) returns boolean
language plpgsql stable as $$
begin
  perform now() at time zone p;
  return true;
exception when others then
  return false;
end $$;

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  status public.tenant_status not null default 'preview',
  timezone text not null default 'Europe/Moscow' check (public.is_valid_tz(timezone)),
  phone text not null default '',
  address text not null default '',
  accent text not null default '#4690FF' check (accent ~ '^#[0-9A-Fa-f]{6}$'),
  slot_minutes int not null default 30 check (slot_minutes between 5 and 240),
  min_notice_minutes int not null default 60 check (min_notice_minutes >= 0),
  cancel_before_hours int not null default 24 check (cancel_before_hours >= 0),
  hero_path text,
  logo_path text,
  created_at timestamptz not null default now()
);

create table public.tenant_members (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  primary key (tenant_id, user_id)
);

create function public.is_member(p_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tenant_members m
                 where m.tenant_id = p_tenant and m.user_id = auth.uid());
$$;

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  active boolean not null default true,
  sort int not null default 0,
  unique (tenant_id, id)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  price_cents int not null check (price_cents >= 0),
  duration_minutes int not null check (duration_minutes between 5 and 20160),
  buffer_minutes int not null default 0 check (buffer_minutes between 0 and 1440),
  active boolean not null default true,
  sort int not null default 0,
  unique (tenant_id, id)
);

-- weekday: 0 = понедельник ... 6 = воскресенье. Часы задают МОМЕНТЫ НАЧАЛА приёма.
create table public.working_hours (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  open_time time not null default '09:00',
  close_time time not null default '18:00',
  closed boolean not null default false,
  primary key (tenant_id, weekday),
  check (closed or open_time < close_time)
);

create table public.days_off (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day date not null,
  note text,
  primary key (tenant_id, day)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  service_id uuid not null,
  resource_id uuid not null,
  customer_name text not null check (char_length(customer_name) between 1 and 80),
  phone text not null check (phone ~ '^\+?[0-9 ()-]{6,20}$'),
  car text not null check (char_length(car) between 1 and 80),
  -- снимок на момент записи: цена и длительность не меняются задним числом
  service_name text not null,
  price_cents int not null check (price_cents >= 0),
  duration_minutes int not null check (duration_minutes > 0),
  buffer_minutes int not null check (buffer_minutes >= 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.booking_status not null default 'booked',
  is_demo boolean not null default false,
  source text not null default 'client' check (source in ('client', 'owner')),
  access_token_hash text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, service_id)  references public.services(tenant_id, id),
  foreign key (tenant_id, resource_id) references public.resources(tenant_id, id),
  check (ends_at > starts_at)
);
create unique index bookings_token_uidx on public.bookings (access_token_hash)
  where access_token_hash is not null;
create index bookings_tenant_start_idx on public.bookings (tenant_id, starts_at);

-- ЕДИНАЯ таблица занятости: и записи, и блокировки постов.
create table public.resource_occupancies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  resource_id uuid not null,
  kind public.occupancy_kind not null,
  booking_id uuid,
  period tstzrange not null,
  reason text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, resource_id) references public.resources(tenant_id, id),
  foreign key (tenant_id, booking_id) references public.bookings(tenant_id, id) on delete cascade,
  check ((kind = 'booking') = (booking_id is not null)),
  check (not isempty(period)),
  constraint resource_no_overlap exclude using gist (resource_id with =, period with &&)
);
create unique index occupancies_booking_uidx on public.resource_occupancies (booking_id)
  where booking_id is not null;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  booking_id uuid not null,
  kind public.payment_kind not null,
  amount_cents int not null check (amount_cents > 0),
  note text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, booking_id) references public.bookings(tenant_id, id)
);
create index payments_booking_idx on public.payments (booking_id);

-- Общие атомарные счётчики (публичные запросы, бюджет LLM)
create table public.rate_limits (
  key text not null,
  bucket timestamptz not null,
  hits bigint not null default 0,
  primary key (key, bucket)
);

create function public.rate_limit_hit(p_key text, p_limit bigint, p_window_seconds int, p_cost bigint default 1)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_bucket timestamptz; v_hits bigint;
begin
  v_bucket := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (key, bucket, hits) values (p_key, v_bucket, p_cost)
  on conflict (key, bucket) do update set hits = r.hits + p_cost
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;
