-- Control de consumo (issue #7). Uso exclusivo del servidor.
-- Los importes son enteros en microdólares (1 USD = 1000000).

create table public.usage_limits (
  singleton boolean primary key default true check (singleton),
  global_limit_microusd bigint not null check (global_limit_microusd between 0 and 50000000),
  identity_limit_microusd bigint not null check (identity_limit_microusd >= 0),
  daily_limit_microusd bigint not null check (daily_limit_microusd >= 0),
  guest_sessions_per_hour integer not null check (guest_sessions_per_hour >= 0),
  guest_sessions_per_day integer not null check (guest_sessions_per_day >= 0)
);

-- El máximo global es decisión del autor. Los demás topes son provisionales hasta medir costos.
insert into public.usage_limits
  (global_limit_microusd, identity_limit_microusd, daily_limit_microusd, guest_sessions_per_hour, guest_sessions_per_day)
values (50000000, 500000, 2000000, 60, 300);

-- Una tarifa está verificada solo si tiene verified_at. Se usa la versión más alta de cada unidad.
create table public.usage_tariffs (
  id bigint generated always as identity primary key,
  provider text not null check (provider ~ '^[a-z0-9][a-z0-9.-]{0,63}$'),
  region text not null check (region ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  model text not null check (model ~ '^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$'),
  unit text not null check (unit ~ '^[a-z][a-z0-9_]{0,31}$'),
  version integer not null check (version > 0),
  price_microusd_per_million bigint check (price_microusd_per_million between 1 and 1000000000000),
  source text,
  verified_at date,
  created_at timestamptz not null default now(),
  unique (provider, region, model, unit, version),
  check (verified_at is null or (price_microusd_per_million is not null and coalesce(length(source), 0) > 0))
);

-- Candidato sin verificar: sin precio ni fecha, así que toda reserva se deniega.
-- Para verificarlo, otra migración añade la versión 2 con identificadores, región, precio, fuente y fecha.
insert into public.usage_tariffs (provider, region, model, unit, version, source)
values
  ('bedrock', 'pendiente', 'nova-2-lite', 'input_token', 1, 'pendiente de verificación'),
  ('bedrock', 'pendiente', 'nova-2-lite', 'output_token', 1, 'pendiente de verificación');

create table public.usage_reservations (
  id uuid primary key default gen_random_uuid(),
  identity_kind text not null check (identity_kind in ('guest', 'account')),
  identity_id text not null check (identity_id ~ '^[A-Za-z0-9_-]{8,128}$'),
  operation text not null check (operation ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9_-]{8,128}$'),
  provider text not null,
  region text not null,
  model text not null,
  max_units jsonb not null,
  prices jsonb not null,
  reserved_microusd bigint not null check (reserved_microusd > 0),
  state text not null default 'reserved' check (state in ('reserved', 'reconciled', 'released', 'pending')),
  actual_units jsonb,
  actual_microusd bigint check (actual_microusd >= 0),
  release_evidence text check (release_evidence in ('not_sent', 'rejected_by_provider', 'provider_records')),
  usage_day date not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (identity_kind, identity_id, operation, idempotency_key),
  check ((state = 'reconciled') = (actual_microusd is not null and actual_units is not null)),
  check ((state = 'released') = (release_evidence is not null))
);

create index usage_reservations_day_idx on public.usage_reservations (usage_day);

create table public.usage_guest_sessions (
  sid text primary key check (sid ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null,
  expires_at timestamptz not null
);

create index usage_guest_sessions_created_idx on public.usage_guest_sessions (created_at);

alter table public.usage_limits enable row level security;
alter table public.usage_tariffs enable row level security;
alter table public.usage_reservations enable row level security;
alter table public.usage_guest_sessions enable row level security;

-- Ningún rol de la API escribe en estas tablas: el servidor (service_role) las cambia solo con las funciones
-- públicas. anon y authenticated no tienen ningún permiso. La plataforma devuelve SELECT a service_role al
-- reiniciar el stack local, así que no se cuenta con que no pueda leer.
revoke all on public.usage_limits, public.usage_tariffs, public.usage_reservations, public.usage_guest_sessions
  from public, anon, authenticated, service_role;
revoke all on sequence public.usage_tariffs_id_seq from public, anon, authenticated, service_role;

-- Función interna, sin execute para ningún rol de la API: p_now solo existe aquí, para que el
-- administrador pruebe fechas. No va en un esquema aparte porque "local reset" solo vacía public.
create function public.usage_reserve_at(
  p_identity_kind text,
  p_identity_id text,
  p_operation text,
  p_idempotency_key text,
  p_provider text,
  p_region text,
  p_model text,
  p_max_units jsonb,
  p_now timestamptz default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_limits public.usage_limits;
  v_existing public.usage_reservations;
  v_now timestamptz;
  v_day date;
  v_prices jsonb;
  v_unverified boolean;
  v_amount bigint;
  v_global numeric;
  v_identity numeric;
  v_daily numeric;
  v_id uuid;
begin
  if p_identity_kind is null or p_identity_kind not in ('guest', 'account')
    or p_identity_id is null or p_identity_id !~ '^[A-Za-z0-9_-]{8,128}$'
    or p_operation is null or p_operation !~ '^[a-z][a-z0-9_.-]{0,63}$'
    or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{8,128}$'
    or p_provider is null or p_region is null or p_model is null
    or p_max_units is null or pg_catalog.jsonb_typeof(p_max_units) <> 'object'
  then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'invalid_request');
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_each(p_max_units) u
    where pg_catalog.jsonb_typeof(u.value) <> 'number' or u.value::text !~ '^[1-9][0-9]{0,8}$'
  ) then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'invalid_request');
  end if;

  -- Cerrojo global: toda reserva y transición se serializa en la base de datos.
  select * into v_limits from public.usage_limits where singleton for update;
  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'not_configured');
  end if;

  -- El reloj se lee después del cerrojo.
  v_now := coalesce(p_now, pg_catalog.clock_timestamp());
  v_day := (v_now at time zone 'UTC')::date;

  select * into v_existing from public.usage_reservations r
  where r.identity_kind = p_identity_kind and r.identity_id = p_identity_id
    and r.operation = p_operation and r.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.provider <> p_provider or v_existing.region <> p_region
      or v_existing.model <> p_model or v_existing.max_units <> p_max_units
    then
      return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'idempotency_conflict');
    end if;
    return pg_catalog.jsonb_build_object(
      'outcome', 'replayed', 'id', v_existing.id, 'state', v_existing.state,
      'reserved_microusd', v_existing.reserved_microusd);
  end if;

  -- Hasta el 12 de febrero de 2027 inclusive, en UTC.
  if v_now >= timestamptz '2027-02-13 00:00:00+00' then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'period_closed');
  end if;

  select
    pg_catalog.jsonb_object_agg(t.unit, pg_catalog.jsonb_build_object('price', t.price_microusd_per_million, 'version', t.version)),
    pg_catalog.bool_or(t.verified_at is null)
  into v_prices, v_unverified
  from (
    select distinct on (unit) unit, price_microusd_per_million, version, verified_at
    from public.usage_tariffs
    where provider = p_provider and region = p_region and model = p_model
    order by unit, version desc
  ) t;

  if v_prices is null or v_unverified then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'tariff_unverified');
  end if;

  -- La petición debe acotar exactamente las unidades que el catálogo cobra.
  if (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(v_prices) k)
    is distinct from (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(p_max_units) k)
  then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'units_mismatch');
  end if;

  select pg_catalog.sum(pg_catalog.ceil(u.value::numeric * (v_prices -> u.key ->> 'price')::numeric / 1000000))::bigint
  into v_amount
  from pg_catalog.jsonb_each_text(p_max_units) u;

  select
    coalesce(pg_catalog.sum(c.cost), 0),
    coalesce(pg_catalog.sum(c.cost) filter (where c.identity_kind = p_identity_kind and c.identity_id = p_identity_id), 0),
    coalesce(pg_catalog.sum(c.cost) filter (where c.usage_day = v_day), 0)
  into v_global, v_identity, v_daily
  from (
    select identity_kind, identity_id, usage_day,
      case state when 'reconciled' then actual_microusd when 'released' then 0 else reserved_microusd end as cost
    from public.usage_reservations
  ) c;

  if v_global + v_amount > least(v_limits.global_limit_microusd, 50000000) then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'global_limit');
  end if;
  if v_identity + v_amount > v_limits.identity_limit_microusd then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'identity_limit');
  end if;
  if v_daily + v_amount > v_limits.daily_limit_microusd then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'daily_limit');
  end if;

  insert into public.usage_reservations
    (identity_kind, identity_id, operation, idempotency_key, provider, region, model,
     max_units, prices, reserved_microusd, usage_day, created_at, updated_at)
  values
    (p_identity_kind, p_identity_id, p_operation, p_idempotency_key, p_provider, p_region, p_model,
     p_max_units, v_prices, v_amount, v_day, v_now, v_now)
  returning id into v_id;

  return pg_catalog.jsonb_build_object(
    'outcome', 'created', 'id', v_id, 'state', 'reserved', 'reserved_microusd', v_amount);
end;
$$;

-- SECURITY DEFINER a propósito: estas tablas no guardan datos de personas, y así ninguna escritura
-- puede saltarse el cerrojo, los topes ni las transiciones, ni siquiera desde service_role.
create function public.usage_reserve(
  p_identity_kind text,
  p_identity_id text,
  p_operation text,
  p_idempotency_key text,
  p_provider text,
  p_region text,
  p_model text,
  p_max_units jsonb
) returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.usage_reserve_at(
    p_identity_kind, p_identity_id, p_operation, p_idempotency_key, p_provider, p_region, p_model, p_max_units);
$$;

-- Transiciones: reserved -> reconciled | released | pending; pending -> reconciled | released.
-- Repetir una transición ya aplicada con los mismos datos no cambia nada.
create function public.usage_transition(
  p_id uuid,
  p_to text,
  p_actual_units jsonb default null,
  p_evidence text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.usage_reservations;
  v_cost bigint;
begin
  perform 1 from public.usage_limits where singleton for update;

  select * into v_row from public.usage_reservations where id = p_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'not_found');
  end if;

  if p_to = 'reconciled' then
    if p_actual_units is null or pg_catalog.jsonb_typeof(p_actual_units) <> 'object' then
      return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'invalid_units', 'state', v_row.state);
    end if;
    if exists (
        select 1 from pg_catalog.jsonb_each(p_actual_units) u
        where pg_catalog.jsonb_typeof(u.value) <> 'number' or u.value::text !~ '^(0|[1-9][0-9]{0,11})$'
      )
      or (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(v_row.prices) k)
        is distinct from (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(p_actual_units) k)
    then
      return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'invalid_units', 'state', v_row.state);
    end if;

    if v_row.state = 'reconciled' and v_row.actual_units = p_actual_units then
      return pg_catalog.jsonb_build_object('outcome', 'ok', 'state', v_row.state, 'actual_microusd', v_row.actual_microusd);
    end if;
    if v_row.state not in ('reserved', 'pending') then
      return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'invalid_transition', 'state', v_row.state);
    end if;

    -- Se registra el costo real completo aunque supere lo reservado.
    select pg_catalog.sum(pg_catalog.ceil(u.value::numeric * (v_row.prices -> u.key ->> 'price')::numeric / 1000000))::bigint
    into v_cost
    from pg_catalog.jsonb_each_text(p_actual_units) u;

    update public.usage_reservations
    set state = 'reconciled', actual_units = p_actual_units, actual_microusd = v_cost, updated_at = pg_catalog.clock_timestamp()
    where id = p_id;
    return pg_catalog.jsonb_build_object('outcome', 'ok', 'state', 'reconciled', 'actual_microusd', v_cost);
  end if;

  if p_to = 'pending' then
    if v_row.state = 'reserved' then
      update public.usage_reservations set state = 'pending', updated_at = pg_catalog.clock_timestamp() where id = p_id;
    elsif v_row.state <> 'pending' then
      return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'invalid_transition', 'state', v_row.state);
    end if;
    return pg_catalog.jsonb_build_object('outcome', 'ok', 'state', 'pending');
  end if;

  if p_to = 'released' then
    if v_row.state = 'released' and v_row.release_evidence = p_evidence then
      return pg_catalog.jsonb_build_object('outcome', 'ok', 'state', 'released');
    end if;
    -- Desde pendiente solo se libera con los registros del proveedor.
    if (v_row.state = 'reserved' and p_evidence in ('not_sent', 'rejected_by_provider', 'provider_records'))
      or (v_row.state = 'pending' and p_evidence = 'provider_records')
    then
      update public.usage_reservations
      set state = 'released', release_evidence = p_evidence, updated_at = pg_catalog.clock_timestamp()
      where id = p_id;
      return pg_catalog.jsonb_build_object('outcome', 'ok', 'state', 'released');
    end if;
  end if;

  return pg_catalog.jsonb_build_object('outcome', 'rejected', 'reason', 'invalid_transition', 'state', v_row.state);
end;
$$;

create function public.usage_register_guest_session(
  p_sid text,
  p_expires_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits public.usage_limits;
  v_now timestamptz;
begin
  select * into v_limits from public.usage_limits where singleton for update;
  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'not_configured');
  end if;
  v_now := pg_catalog.clock_timestamp();

  if (select pg_catalog.count(*) from public.usage_guest_sessions where created_at > v_now - interval '1 hour')
      >= v_limits.guest_sessions_per_hour
    or (select pg_catalog.count(*) from public.usage_guest_sessions where created_at > v_now - interval '24 hours')
      >= v_limits.guest_sessions_per_day
  then
    return pg_catalog.jsonb_build_object('outcome', 'denied', 'reason', 'session_limit');
  end if;

  insert into public.usage_guest_sessions (sid, created_at, expires_at) values (p_sid, v_now, p_expires_at);
  return pg_catalog.jsonb_build_object('outcome', 'created');
end;
$$;

revoke all on function public.usage_reserve_at(text, text, text, text, text, text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;

revoke all on function public.usage_reserve(text, text, text, text, text, text, text, jsonb),
  public.usage_transition(uuid, text, jsonb, text),
  public.usage_register_guest_session(text, timestamptz)
  from public, anon, authenticated;

grant execute on function public.usage_reserve(text, text, text, text, text, text, text, jsonb),
  public.usage_transition(uuid, text, jsonb, text),
  public.usage_register_guest_session(text, timestamptz)
  to service_role;
