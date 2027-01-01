// Pruebas contra el backend local de Amplify Gen 3. Borran los datos de consumo de ese stack.
//   node --test tests/db/usage/usage.db.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import { createServerAdmin, defaultChainCredentialsProvider } from "@aws-amplifygen3/auth-js/server";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { accountIdentity } from "../../../src/lib/usage/identity.ts";
import {
  createUsageService,
  ProviderNotExecutedError,
  type ProviderCall,
  type ReservationRequest,
  type UsageLogEntry,
} from "../../../src/lib/usage/service.ts";
import { createBackendUsageStore, type ReserveInput } from "../../../src/lib/usage/store.ts";

function cli(...args: string[]) {
  return JSON.parse(execFileSync("aws", ["amplifygen3", "local", ...args, "--output", "json"], { encoding: "utf8" }));
}

const status = cli("status").data;
const endpoint: string = status.endpoint;
assert.match(endpoint, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/, "solo contra el backend local");

// El administrador usa el psql del contenedor (la CLI tarda segundos).
const container = `amplify_${status.project}`;
const psql = (sql: string) =>
  execFileSync(
    "docker",
    ["exec", container, "psql", "-U", "amplify_admin", "-d", "amplify", "-v", "ON_ERROR_STOP=1", "-tAc", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
const admin = (sql: string) => void psql(sql);
const query = (sql: string): Record<string, unknown>[] =>
  JSON.parse(psql(`select coalesce(json_agg(q), '[]') from (${sql}) q`));
const server = createClient(endpoint, { awsCredentialsProvider: defaultChainCredentialsProvider("test") });

const select = async (table: string) => query(`select * from public.${table}`);
const store = createBackendUsageStore(endpoint);
const logs: UsageLogEntry[] = [];
const secret = "test-only-secret-".padEnd(48, "x");
const usage = createUsageService({ store, secret, log: (entry) => logs.push(entry) });

const TARIFF = { provider: "test-provider", region: "test-region", model: "test-model" };
// 1 microdólar por token de entrada y 2 por token de salida: MAX cuesta 100.
const MAX = { input_token: 50, output_token: 25 };
const HIGH = 1_000_000_000;

const newIdentity = () => accountIdentity(`test-${randomUUID()}`)!;

function request(overrides: Partial<ReservationRequest> = {}): ReservationRequest {
  return {
    identity: newIdentity(),
    operation: "tutor.review",
    idempotencyKey: randomUUID(),
    ...TARIFF,
    maxUnits: MAX,
    ...overrides,
  };
}

function limits(values: { global?: number; identity?: number; daily?: number; perHour?: number; perDay?: number }) {
  const { global = 50_000_000, identity = HIGH, daily = HIGH, perHour = 1000, perDay = 1000 } = values;
  admin(
    `update public.usage_limits set global_limit_microusd = ${global}, identity_limit_microusd = ${identity},
     daily_limit_microusd = ${daily}, guest_sessions_per_hour = ${perHour}, guest_sessions_per_day = ${perDay}`,
  );
}

const reservations = () => select("usage_reservations");

async function committed() {
  let total = 0;
  for (const r of await reservations()) {
    total += Number(r.state === "reconciled" ? r.actual_microusd : r.state === "released" ? 0 : r.reserved_microusd);
  }
  return total;
}

const row = async (id: string) => (await reservations()).find((r) => r.id === id)!;

const reserve = (input: ReserveInput) => store.reserve(input);

// Fechas de prueba: solo el administrador alcanza la función interna con reloj.
function reserveAt(input: ReserveInput, instant: string) {
  const { identity, operation, idempotencyKey, provider, region, model, maxUnits } = input;
  const values = [identity.kind, identity.id, operation, idempotencyKey, provider, region, model];
  const literals = [...values, JSON.stringify(maxUnits), instant].map((v) => `'${v.replaceAll("'", "''")}'`);
  return JSON.parse(psql(`select public.usage_reserve_at(${literals.join(", ")})`)) as {
    outcome: string;
    reason?: string;
  };
}

async function createdId(overrides: Partial<ReservationRequest> = {}) {
  const result = await reserve(request(overrides));
  assert.equal(result.outcome, "created");
  return (result as { id: string }).id;
}

function tally(results: { outcome: string; reason?: string }[]) {
  const counts: Record<string, number> = {};
  for (const result of results) {
    const key = result.reason ?? result.outcome;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

let originalLimits: Record<string, unknown>;

before(() => {
  originalLimits = query("select * from public.usage_limits")[0]!;
  admin(
    `with d as (delete from public.usage_tariffs where provider = 'test-provider' and model <> 'test-model')
     insert into public.usage_tariffs (provider, region, model, unit, version, price_microusd_per_million, source, verified_at)
     values ('test-provider', 'test-region', 'test-model', 'input_token', 1, 1000000, 'prueba local', current_date),
            ('test-provider', 'test-region', 'test-model', 'output_token', 1, 2000000, 'prueba local', current_date)
     on conflict (provider, region, model, unit, version) do nothing`,
  );
});

const CLEAN = `with r as (delete from public.usage_reservations), s as (delete from public.usage_guest_sessions)`;

beforeEach(() => {
  admin(`${CLEAN} update public.usage_limits set global_limit_microusd = 50000000, identity_limit_microusd = ${HIGH},
    daily_limit_microusd = ${HIGH}, guest_sessions_per_hour = 1000, guest_sessions_per_day = 1000`);
  logs.length = 0;
});

after(() => {
  admin("delete from public.usage_reservations");
  admin("delete from public.usage_guest_sessions");
  admin("delete from public.usage_tariffs where provider = 'test-provider'");
  limits({
    global: Number(originalLimits.global_limit_microusd),
    identity: Number(originalLimits.identity_limit_microusd),
    daily: Number(originalLimits.daily_limit_microusd),
    perHour: Number(originalLimits.guest_sessions_per_hour),
    perDay: Number(originalLimits.guest_sessions_per_day),
  });
});

describe("1. tablas y funciones solo del servidor", () => {
  const TABLES = ["usage_limits", "usage_tariffs", "usage_reservations", "usage_guest_sessions"];
  const RPCS: [string, Record<string, unknown>][] = [
    [
      "usage_reserve",
      {
        p_identity_kind: "guest",
        p_identity_id: "a".repeat(22),
        p_operation: "tutor.review",
        p_idempotency_key: "clave-de-prueba",
        p_provider: TARIFF.provider,
        p_region: TARIFF.region,
        p_model: TARIFF.model,
        p_max_units: MAX,
      },
    ],
    [
      "usage_reserve_at",
      {
        p_identity_kind: "guest", p_identity_id: "a".repeat(22), p_operation: "tutor.review",
        p_idempotency_key: "clave-de-prueba", p_provider: TARIFF.provider, p_region: TARIFF.region,
        p_model: TARIFF.model, p_max_units: MAX, p_now: "2027-02-01T00:00:00Z",
      },
    ],
    ["usage_transition", { p_id: randomUUID(), p_to: "released", p_evidence: "not_sent" }],
    ["usage_register_guest_session", { p_sid: "a".repeat(22), p_expires_at: "2027-01-10T00:00:00Z" }],
  ];

  async function assertNoTableAccess(client: ReturnType<typeof createClient>, httpStatus: 401 | 403, reads = true) {
    for (const table of TABLES) {
      const [column, value] = {
        usage_limits: ["singleton", "true"],
        usage_tariffs: ["provider", "x"],
        usage_reservations: ["id", randomUUID()],
        usage_guest_sessions: ["sid", "x"],
      }[table] as [string, string];
      for (const attempt of [
        ...(reads ? [client.from(table).select("*")] : []),
        client.from(table).insert({ [column]: value } as never),
        client.from(table).update({ [column]: value }).eq(column, value),
        client.from(table).delete().eq(column, value),
      ]) {
        const { data, error, status } = await attempt;
        assert.equal(error?.code, "42501", `${table} debería denegar`);
        assert.equal(status, httpStatus);
        assert.equal(data, null);
      }
    }
  }

  async function assertNoAccess(client: ReturnType<typeof createClient>, httpStatus: 401 | 403) {
    await assertNoTableAccess(client, httpStatus);
    for (const [name, args] of RPCS) {
      const { error, status } = await client.rpc(name, args);
      assert.equal(error?.code, "42501", `${name} debería denegar`);
      assert.equal(status, httpStatus);
    }
  }

  test("anon no lee, escribe ni ejecuta", async () => {
    await assertNoAccess(createClient(endpoint, status.publishable_key), 401);
  });

  test("una cuenta autenticada no lee, escribe ni ejecuta", async () => {
    const client = createClient(endpoint, status.publishable_key);
    const email = `usage-${randomUUID()}@example.test`;
    const signedUp = await client.auth.signUp.email({ email, password: randomUUID(), name: "Prueba de consumo" });
    assert.equal(signedUp.error, null);
    try {
      // 403 en vez de 401 confirma que las peticiones van como `authenticated`.
      await assertNoAccess(client, 403);
      assert.equal((await reservations()).length, 0);
    } finally {
      const users = createServerAdmin({ baseUrl: `${endpoint}/auth` });
      await users.deleteUser({ userId: signedUp.data!.user!.id });
    }
  });

  // La lectura de service_role no se exige ni se prohíbe: la plataforma se la devuelve al reiniciar.
  test("service_role no escribe en ninguna tabla", async () => {
    await assertNoTableAccess(server, 403, false);
  });

  test("service_role no puede reescribir un costo, bajar una reserva ni insertar filas", async () => {
    const reconciled = await createdId();
    await store.transition(reconciled, { to: "reconciled", actualUnits: { input_token: 10, output_token: 5 } });
    const open = await createdId();
    const before = await reservations();
    for (const attempt of [
      server.from("usage_reservations").update({ actual_microusd: 0 }).eq("id", reconciled),
      server.from("usage_reservations").update({ reserved_microusd: 1 }).eq("id", open),
      server.from("usage_reservations").insert({
        identity_kind: "guest", identity_id: "a".repeat(22), operation: "x", idempotency_key: "directa-1",
        provider: "x", region: "x", model: "x", max_units: {}, prices: {}, reserved_microusd: 1,
        usage_day: "2027-01-01", created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z",
      } as never),
      server.from("usage_guest_sessions").insert({
        sid: "a".repeat(22), created_at: "2027-01-01T00:00:00Z", expires_at: "2027-01-02T00:00:00Z",
      } as never),
      server.from("usage_limits").update({ singleton: true } as never).eq("singleton", true),
    ]) {
      assert.equal((await attempt).error?.code, "42501");
    }
    assert.deepEqual(await reservations(), before);
    assert.deepEqual(await select("usage_guest_sessions"), []);
  });

  test("catálogo de permisos: ningún rol escribe tablas y solo service_role ejecuta las funciones públicas", () => {
    const tables = query(
      `select r.role, c.relname, p.privilege from pg_class c
       cross join (values ('anon'), ('authenticated'), ('service_role')) r(role)
       cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relname like 'usage%' and c.relkind = 'r'
         and (has_table_privilege(r.role, c.oid, p.privilege)
           or (p.privilege in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege(r.role, c.oid, p.privilege)))
         and not (r.role = 'service_role' and p.privilege = 'SELECT')`,
    );
    assert.deepEqual(tables, []);

    const sequences = query(
      `select r.role, c.relname, p.privilege from pg_class c
       cross join (values ('anon'), ('authenticated'), ('service_role')) r(role)
       cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relname like 'usage%' and c.relkind = 'S'
         and has_sequence_privilege(r.role, c.oid, p.privilege)
         and not (r.role = 'service_role' and p.privilege = 'SELECT')`,
    );
    assert.deepEqual(sequences, []);

    const functions = query(
      `select n.nspname || '.' || p.proname as name, p.prosecdef as definer, array_to_string(p.proconfig, ',') as config,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
         has_function_privilege('service_role', p.oid, 'execute')
           as server
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'usage%'
       order by 1`,
    );
    const exposed = { definer: true, config: 'search_path=""', anon: false, authenticated: false, server: true };
    assert.deepEqual(functions, [
      { name: "public.usage_register_guest_session", ...exposed },
      { name: "public.usage_reserve", ...exposed },
      { name: "public.usage_reserve_at", definer: false, config: 'search_path=""', anon: false, authenticated: false, server: false },
      { name: "public.usage_transition", ...exposed },
    ]);
  });

  test("el servidor no puede pasar un reloj a la base de datos", async () => {
    const direct = await server.rpc("usage_reserve_at", RPCS[1]![1]);
    assert.equal(direct.error?.code, "42501");
    const { error } = await server.rpc("usage_reserve", {
      p_identity_kind: "guest", p_identity_id: "a".repeat(22), p_operation: "tutor.review",
      p_idempotency_key: "reloj-falso", p_provider: TARIFF.provider, p_region: TARIFF.region,
      p_model: TARIFF.model, p_max_units: MAX, p_now: "2027-02-01T00:00:00Z",
    });
    assert.ok(error);
    assert.deepEqual(await reservations(), []);
  });
});

describe("2. reservas simultáneas", () => {
  test("60 identidades a la vez no superan el tope global", async () => {
    limits({ global: 1000 });
    const results = await Promise.all(Array.from({ length: 60 }, () => reserve(request())));
    assert.deepEqual(tally(results), { created: 10, global_limit: 50 });
    assert.equal(await committed(), 1000);
  });

  test("60 reservas de una identidad no superan su tope", async () => {
    limits({ identity: 750 });
    const identity = newIdentity();
    const results = await Promise.all(Array.from({ length: 60 }, () => reserve(request({ identity }))));
    assert.deepEqual(tally(results), { created: 7, identity_limit: 53 });
    assert.equal(await committed(), 700);
  });

  test("60 identidades a la vez no superan el tope diario", async () => {
    limits({ daily: 1200 });
    const results = await Promise.all(Array.from({ length: 60 }, () => reserve(request())));
    assert.deepEqual(tally(results), { created: 12, daily_limit: 48 });
    assert.equal(await committed(), 1200);
  });

  test("60 envíos de la misma clave abren una sola reserva y llaman una vez", async () => {
    const shared = request();
    let calls = 0;
    const results = await Promise.all(
      Array.from({ length: 60 }, () =>
        usage.withReservation(shared, async () => {
          calls += 1;
          return { value: "ok", units: MAX };
        }),
      ),
    );
    assert.equal(calls, 1);
    assert.equal(results.filter((r) => r.status === "completed").length, 1);
    assert.equal(results.filter((r) => r.status === "duplicate").length, 59);
    assert.equal((await reservations()).length, 1);
  });

  test("el máximo de USD 50 se agota exactamente con los topes reales", async () => {
    const almost = { input_token: 999_999_998 - 950_000_000, output_token: 1 };
    const first = await reserve(request({ maxUnits: almost }));
    assert.equal(first.outcome, "created");
    assert.equal(await committed(), 50_000_000);
    assert.deepEqual(tally([await reserve(request())]), { global_limit: 1 });
    assert.throws(() => admin("update public.usage_limits set global_limit_microusd = 50000001"));
  });
});

describe("3. idempotencia", () => {
  test("repetir devuelve la misma reserva; cambiar parámetros se rechaza", async () => {
    const original = request();
    const first = await reserve(original);
    const again = await reserve(original);
    assert.equal(first.outcome, "created");
    assert.equal(again.outcome, "replayed");
    assert.equal((again as { id: string }).id, (first as { id: string }).id);

    for (const change of [
      { maxUnits: { input_token: 51, output_token: 25 } },
      { model: "otro-modelo" },
      { region: "otra-region" },
    ]) {
      assert.deepEqual(await reserve({ ...original, ...change }), { outcome: "denied", reason: "idempotency_conflict" });
    }
    assert.equal(await committed(), 100);

    assert.equal((await reserve({ ...original, operation: "tutor.question" })).outcome, "created");
    assert.equal((await reserve({ ...original, identity: newIdentity() })).outcome, "created");
  });
});

describe("4. estados", () => {
  const ok = async (id: string, transition: Parameters<typeof store.transition>[1]) =>
    assert.equal((await store.transition(id, transition)).outcome, "ok");
  const rejected = async (id: string, transition: Parameters<typeof store.transition>[1], reason = "invalid_transition") => {
    const before = await row(id);
    const result = await store.transition(id, transition);
    assert.equal(result.outcome, "rejected");
    assert.equal((result as { reason: string }).reason, reason);
    assert.deepEqual(await row(id), before);
  };
  const reconcile = { to: "reconciled", actualUnits: { input_token: 10, output_token: 5 } } as const;

  test("reservada -> conciliada, terminal", async () => {
    const id = await createdId();
    await ok(id, reconcile);
    await ok(id, reconcile);
    assert.equal(await committed(), 20);
    await rejected(id, { to: "reconciled", actualUnits: { input_token: 1, output_token: 1 } });
    await rejected(id, { to: "pending" });
    await rejected(id, { to: "released", evidence: "provider_records" });
  });

  test("reservada -> liberada, terminal", async () => {
    for (const evidence of ["not_sent", "rejected_by_provider"] as const) {
      const id = await createdId();
      await ok(id, { to: "released", evidence });
      await ok(id, { to: "released", evidence });
      await rejected(id, reconcile);
      await rejected(id, { to: "pending" });
    }
    assert.equal(await committed(), 0);
  });

  test("pendiente conserva la reserva y solo se libera con registros del proveedor", async () => {
    const id = await createdId();
    await ok(id, { to: "pending" });
    await ok(id, { to: "pending" });
    assert.equal(await committed(), 100);
    await rejected(id, { to: "released", evidence: "not_sent" });
    await rejected(id, { to: "released", evidence: "rejected_by_provider" });
    await ok(id, { to: "released", evidence: "provider_records" });
    assert.equal(await committed(), 0);

    const other = await createdId();
    await ok(other, { to: "pending" });
    await ok(other, reconcile);
    assert.equal((await row(other)).state, "reconciled");
  });

  test("datos no válidos no cambian la reserva", async () => {
    const id = await createdId();
    const invalid: Record<string, number>[] = [
      {},
      { input_token: 1 },
      { input_token: -1, output_token: 1 },
      { input_token: 1.5, output_token: 1 },
      { input_token: 1, output_token: 1, otra: 1 },
    ];
    for (const actualUnits of invalid) await rejected(id, { to: "reconciled", actualUnits }, "invalid_units");
    await rejected(id, { to: "released", evidence: "porque-si" as "not_sent" });
    assert.equal((await store.transition(randomUUID(), { to: "pending" })).outcome, "rejected");
  });
});

describe("5. costo real superior a lo reservado", () => {
  test("se contabiliza completo y bloquea nuevas reservas", async () => {
    limits({ global: 1000 });
    const id = await createdId();
    const result = await store.transition(id, { to: "reconciled", actualUnits: { input_token: 500, output_token: 500 } });
    assert.deepEqual(result, { outcome: "ok", state: "reconciled", actual_microusd: 1500 });
    assert.equal((await row(id)).reserved_microusd, 100);
    assert.equal((await row(id)).actual_microusd, 1500);
    assert.deepEqual(tally([await reserve(request())]), { global_limit: 1 });
  });

  test("1000000000 unidades se contabilizan completas", async () => {
    const result = await usage.withReservation(request(), async () => ({
      value: "ok",
      units: { input_token: 1_000_000_000, output_token: 1_000_000_000 },
    }));
    assert.equal(result.status, "completed");
    assert.equal((result as { settlement: string }).settlement, "reconciled");
    assert.equal((result as { costMicroUsd: number }).costMicroUsd, 3_000_000_000);
    assert.equal(await committed(), 3_000_000_000);
    assert.deepEqual(tally([await reserve(request())]), { global_limit: 1 });
  });

  test("todas las unidades a cero concilian con costo cero", async () => {
    const result = await usage.withReservation(request(), async () => ({
      value: "ok",
      units: { input_token: 0, output_token: 0 },
    }));
    assert.equal((result as { settlement: string }).settlement, "reconciled");
    assert.equal((result as { costMicroUsd: number }).costMicroUsd, 0);
    assert.equal(await committed(), 0);
  });

  test("redondea hacia arriba en microdólares enteros", async () => {
    admin(
      `insert into public.usage_tariffs (provider, region, model, unit, version, price_microusd_per_million, source, verified_at)
       values ('test-provider', 'test-region', 'fraccion', 'input_token', 1, 60000, 'prueba local', current_date)`,
    );
    const result = await reserve(request({ model: "fraccion", maxUnits: { input_token: 17 } }));
    assert.equal((result as { reserved_microusd: number }).reserved_microusd, 2);
  });
});

describe("6. periodo con reloj inyectado", () => {
  test("se reserva el 12 de febrero de 2027 inclusive y no después", () => {
    assert.equal(reserveAt(request(), "2027-02-12T23:59:59.999Z").outcome, "created");
    for (const instant of ["2027-02-13T00:00:00Z", "2027-03-01T00:00:00Z", "2030-01-01T00:00:00Z"]) {
      assert.deepEqual(reserveAt(request(), instant), { outcome: "denied", reason: "period_closed" });
    }
  });

  test("el tope global no se reinicia por día ni por mes; el diario sí", async () => {
    limits({ global: 200, daily: 100 });
    assert.equal((await reserve(request())).outcome, "created");
    assert.deepEqual(tally([await reserve(request())]), { daily_limit: 1 });
    assert.equal(reserveAt(request(), "2027-01-20T12:00:00Z").outcome, "created");
    assert.deepEqual(tally([reserveAt(request(), "2027-02-05T12:00:00Z")]), { global_limit: 1 });
  });
});

describe("7. tarifas y fallos", () => {
  const reason = async (overrides: Partial<ReservationRequest>) => {
    const result = await usage.withReservation(request(overrides), async () => assert.fail("no debe llamar al proveedor"));
    return (result as { reason: string }).reason;
  };

  test("sin tarifa verificada se deniega", async () => {
    const candidate = { provider: "bedrock", region: "pendiente", model: "nova-2-lite" };
    assert.equal(await reason(candidate), "tariff_unverified");
    assert.equal(await reason({ model: "desconocido" }), "tariff_unverified");
    const catalog = await select("usage_tariffs");
    assert.deepEqual(catalog.filter((t) => t.provider !== "test-provider" && t.verified_at !== null), []);
  });

  test("una versión nueva sin verificar invalida la anterior", async () => {
    admin(
      `insert into public.usage_tariffs (provider, region, model, unit, version)
       values ('test-provider', 'test-region', 'test-model', 'input_token', 2)`,
    );
    try {
      assert.equal(await reason({}), "tariff_unverified");
    } finally {
      admin("delete from public.usage_tariffs where provider = 'test-provider' and version = 2");
    }
  });

  test("hay que acotar todas las unidades cobradas, con enteros positivos", async () => {
    assert.equal(await reason({ maxUnits: { input_token: 1 } }), "units_mismatch");
    assert.equal(await reason({ maxUnits: { ...MAX, otra: 1 } }), "units_mismatch");
    for (const input_token of [0, -1, 1.5, Number.NaN, 1e12]) {
      assert.equal(await reason({ maxUnits: { input_token, output_token: 1 } }), "invalid_request");
    }
    assert.equal(await reason({ idempotencyKey: "persona@example.test" }), "invalid_request");
    // La base de datos valida igual, aunque se salte la validación de la aplicación.
    for (const bad of [{ maxUnits: { input_token: 0, output_token: 1 } }, { idempotencyKey: "persona@example.test" }]) {
      assert.deepEqual(await reserve(request(bad)), { outcome: "denied", reason: "invalid_request" });
    }
    assert.equal(await committed(), 0);
  });

  test("sin base de datos se deniega", async () => {
    const down = createUsageService({ store: createBackendUsageStore("http://127.0.0.1:9"), secret, log: () => {} });
    const result = await down.withReservation(request(), async () => assert.fail("no debe llamar al proveedor"));
    assert.deepEqual(result, { status: "denied", reason: "storage_unavailable" });
    assert.deepEqual(await down.ensureGuestSession(undefined), { ok: false, reason: "storage_unavailable" });
  });
});

describe("8. sesiones de invitado", () => {
  test("limita la creación, también en simultáneo, y reutiliza la cookie válida", async () => {
    limits({ perHour: 10 });
    const results = await Promise.all(Array.from({ length: 50 }, () => usage.ensureGuestSession(undefined)));
    const created = results.filter((r) => r.ok);
    assert.equal(created.length, 10);
    assert.ok(results.every((r) => r.ok || r.reason === "session_limit"));

    const first = created[0] as { cookie: { value: string }; identity: { id: string } };
    const reused = await usage.ensureGuestSession(first.cookie.value);
    assert.ok(reused.ok && reused.identity.id === first.identity.id && !reused.cookie);
    assert.equal((await select("usage_guest_sessions")).length, 10);
  });

  test("el límite diario de sesiones se aplica además del horario", async () => {
    limits({ perDay: 2 });
    const results = [];
    for (let i = 0; i < 3; i += 1) results.push(await usage.ensureGuestSession(undefined));
    assert.deepEqual(results.map((r) => r.ok), [true, true, false]);
  });

  test("borrar la cookie no amplía el tope global", async () => {
    limits({ global: 100, identity: 100 });
    const call: ProviderCall<string> = async () => ({ value: "ok", units: MAX });
    const statuses = [];
    for (let i = 0; i < 2; i += 1) {
      const session = await usage.ensureGuestSession(undefined);
      assert.ok(session.ok);
      statuses.push(await usage.withReservation(request({ identity: session.identity }), call));
    }
    assert.equal(statuses[0]!.status, "completed");
    assert.deepEqual(statuses[1], { status: "denied", reason: "global_limit" });
  });
});

describe("10. withReservation con un proveedor falso", () => {
  let provider: Server;
  let url: string;
  let hits = 0;

  before(async () => {
    provider = createServer((incoming, response) => {
      hits += 1;
      const mode = incoming.url!.slice(1);
      if (mode === "drop") return void incoming.socket.destroy();
      if (mode === "fail") return void response.writeHead(500).end("CV-SECRETO");
      if (mode === "refuse") return void response.writeHead(429).end();
      const delay = mode === "slow" ? 100 : mode === "hang" ? 2_000 : 0;
      setTimeout(() => response.end(JSON.stringify({ text: "CV-SECRETO", units: { input_token: 40, output_token: 10 } })), delay);
    });
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  });

  after(() => {
    provider.closeAllConnections();
    provider.close();
  });

  const adapter = (mode: string): ProviderCall<string> => async ({ signal }) => {
    const response = await fetch(`${url}/${mode}`, { method: "POST", signal });
    if (response.status === 429) throw new ProviderNotExecutedError("rejected_by_provider");
    if (!response.ok) throw new Error(await response.text());
    const body = (await response.json()) as { text: string; units: Record<string, number> };
    return { value: body.text, units: body.units };
  };

  test("una respuesta tardía se concilia desde pendiente con las unidades reales", async () => {
    hits = 0;
    const late: ProviderCall<string> = async () => {
      // Ignora el aborto: el proveedor ya había aceptado la petición.
      const response = await fetch(`${url}/hang`, { method: "POST" });
      const body = (await response.json()) as { text: string; units: Record<string, number> };
      return { value: body.text, units: { input_token: 500, output_token: 500 } };
    };
    const shared = request({ timeoutMs: 300 });
    const result = await usage.withReservation(shared, late);
    assert.equal(result.status, "unknown");
    const id = (result as { reservationId: string }).reservationId;
    assert.equal((await row(id)).state, "pending");

    assert.equal(await (result as { lateSettlement: Promise<string> }).lateSettlement, "reconciled");
    assert.equal((await row(id)).actual_microusd, 1500);
    assert.equal(await committed(), 1500);
    assert.equal(hits, 1);
  });

  const cases = [
    { mode: "ok", status: "completed", state: "reconciled", total: 60 },
    { mode: "slow", status: "completed", state: "reconciled", total: 60 },
    { mode: "hang", status: "unknown", state: "pending", total: 100 },
    { mode: "fail", status: "unknown", state: "pending", total: 100 },
    { mode: "drop", status: "unknown", state: "pending", total: 100 },
    { mode: "refuse", status: "not_executed", state: "released", total: 0 },
  ];

  for (const expected of cases) {
    test(`proveedor "${expected.mode}" deja la reserva ${expected.state} y no repite la llamada`, async () => {
      hits = 0;
      const shared = request({ timeoutMs: 500 });
      const result = await usage.withReservation(shared, adapter(expected.mode));
      assert.equal(result.status, expected.status);
      const id = (result as { reservationId: string }).reservationId;
      assert.equal((await row(id)).state, expected.state);
      assert.equal(await committed(), expected.total);

      const retry = await usage.withReservation(shared, adapter(expected.mode));
      assert.deepEqual(retry, { status: "duplicate", reservationId: id, state: expected.state });
      assert.equal(hits, 1);

      const persisted = JSON.stringify([logs, await reservations()]);
      assert.ok(!persisted.includes("CV-SECRETO"), "ni registros ni filas contienen contenido");
      assert.ok(!persisted.includes(secret));
      assert.ok(!JSON.stringify(logs).includes(shared.identity.id), "los registros no llevan identidad");
    });
  }
});
