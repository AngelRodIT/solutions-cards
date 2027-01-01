// Sin Docker ni claves. Los topes y la atomicidad se prueban en tests/db/usage.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GUEST_COOKIE_NAME, GUEST_SESSION_SECONDS } from "../src/lib/usage/guest-session.ts";
import { accountIdentity, type VerifiedIdentity } from "../src/lib/usage/identity.ts";
import {
  createUsageService,
  ProviderNotExecutedError,
  type ReservationRequest,
  type UsageLogEntry,
} from "../src/lib/usage/service.ts";
import type { Transition, UsageStore } from "../src/lib/usage/store.ts";

const secret = "test-only-secret-".padEnd(48, "x");
const NOW = new Date("2027-01-05T10:00:00Z");
const UNITS = { input_token: 10, output_token: 5 };

function fakeStore(overrides: Partial<UsageStore> = {}) {
  const calls: string[] = [];
  const transitions: Transition[] = [];
  const store: UsageStore = {
    async reserve() {
      calls.push("reserve");
      return { outcome: "created", id: "reserva-1", state: "reserved", reserved_microusd: 100 };
    },
    async transition(_id, transition) {
      calls.push(transition.to);
      transitions.push(transition);
      return { outcome: "ok", state: transition.to, actual_microusd: 40 };
    },
    async registerGuestSession() {
      calls.push("session");
      return { outcome: "created" };
    },
    ...overrides,
  };
  return { store, calls, transitions };
}

function setup(overrides: Partial<UsageStore> = {}, options: { secret?: string; now?: () => Date } = {}) {
  const fake = fakeStore(overrides);
  const logs: UsageLogEntry[] = [];
  const usage = createUsageService({
    store: fake.store,
    secret,
    now: () => NOW,
    log: (entry) => logs.push(entry),
    ...options,
  });
  return { ...fake, usage, logs };
}

const request = (overrides: Partial<ReservationRequest> = {}): ReservationRequest => ({
  identity: accountIdentity("cuenta-de-prueba")!,
  operation: "tutor.review",
  idempotencyKey: "clave-de-prueba",
  provider: "proveedor",
  region: "region",
  model: "modelo",
  maxUnits: UNITS,
  ...overrides,
});

const ok = async () => ({ value: "respuesta", units: UNITS });
const never = async () => assert.fail("no debe llamar al proveedor");

describe("sesión de invitado", () => {
  test("emite una cookie protegida, firmada y con caducidad", async () => {
    const { usage } = setup();
    const session = await usage.ensureGuestSession(undefined);
    assert.ok(session.ok && session.cookie);
    const { value, ...attributes } = session.cookie;
    assert.deepEqual(attributes, {
      name: GUEST_COOKIE_NAME,
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: GUEST_SESSION_SECONDS,
    });
    assert.equal(usage.readGuestIdentity(value)?.id, session.identity.id);
  });

  test("rechaza valores manipulados, ajenos, caducados o enviados por el cliente", async () => {
    let now = NOW;
    const { usage } = setup({}, { now: () => now });
    const session = await usage.ensureGuestSession(undefined);
    assert.ok(session.ok && session.cookie);
    const [version, sid, expires, signature] = session.cookie.value.split(".") as [string, string, string, string];

    for (const value of [
      undefined,
      "",
      sid,
      `${version}.${sid}.${expires}`,
      [version, "A".repeat(22), expires, signature].join("."),
      [version, sid, String(Number(expires) + 1), signature].join("."),
      [version, sid, expires, "A".repeat(43)].join("."),
    ]) {
      assert.equal(usage.readGuestIdentity(value), null, String(value));
    }
    assert.equal(setup({}, { secret: "y".repeat(48) }).usage.readGuestIdentity(session.cookie.value), null);

    now = new Date(Number(expires) * 1000);
    assert.equal(usage.readGuestIdentity(session.cookie.value), null);
  });

  test("respeta el límite de creación y no registra al reutilizar", async () => {
    const limited = setup({ registerGuestSession: async () => ({ outcome: "denied", reason: "session_limit" }) });
    assert.deepEqual(await limited.usage.ensureGuestSession(undefined), { ok: false, reason: "session_limit" });

    const { usage, calls } = setup();
    const session = await usage.ensureGuestSession(undefined);
    assert.ok(session.ok && session.cookie);
    await usage.ensureGuestSession(session.cookie.value);
    assert.deepEqual(calls, ["session"]);
  });
});

describe("las operaciones de pago se cierran", () => {
  test("sin secreto o con uno corto, sin lanzar errores", async () => {
    for (const bad of [undefined, "", "corto"]) {
      const { usage, calls } = setup({}, { secret: bad });
      assert.deepEqual(await usage.withReservation(request(), never), { status: "denied", reason: "not_configured" });
      assert.deepEqual(await usage.ensureGuestSession(undefined), { ok: false, reason: "not_configured" });
      assert.equal(usage.readGuestIdentity("v1.x"), null);
      assert.deepEqual(calls, []);
    }
  });

  test("sin backend configurado", async () => {
    const usage = createUsageService({ store: undefined, secret, log: () => {} });
    assert.deepEqual(await usage.withReservation(request(), never), { status: "denied", reason: "not_configured" });
  });

  test("con una identidad que no creó el servidor", async () => {
    const { usage, calls } = setup();
    const forged = { kind: "account", id: "cuenta-de-prueba" } as VerifiedIdentity;
    assert.deepEqual(await usage.withReservation(request({ identity: forged }), never), {
      status: "denied",
      reason: "invalid_identity",
    });
    assert.deepEqual(calls, []);
    assert.equal(accountIdentity("persona@example.test"), null);
  });

  test("si falla la base de datos o se deniega la reserva", async () => {
    const failing = setup({ reserve: () => Promise.reject(new Error("sin conexión")) });
    assert.deepEqual(await failing.usage.withReservation(request(), never), {
      status: "denied",
      reason: "storage_unavailable",
    });
    const full = setup({ reserve: async () => ({ outcome: "denied", reason: "global_limit" }) });
    assert.deepEqual(await full.usage.withReservation(request(), never), { status: "denied", reason: "global_limit" });
  });

  test("una clave repetida no vuelve a llamar al proveedor", async () => {
    const { usage } = setup({
      reserve: async () => ({ outcome: "replayed", id: "reserva-1", state: "pending", reserved_microusd: 100 }),
    });
    assert.deepEqual(await usage.withReservation(request(), never), {
      status: "duplicate",
      reservationId: "reserva-1",
      state: "pending",
    });
  });
});

describe("withReservation", () => {
  test("reserva, ejecuta una vez y concilia las unidades reales", async () => {
    const { usage, calls, transitions } = setup();
    let executions = 0;
    const result = await usage.withReservation(request(), async () => {
      executions += 1;
      return { value: "respuesta", units: { input_token: 4, output_token: 2 } };
    });
    assert.deepEqual(result, {
      status: "completed",
      reservationId: "reserva-1",
      value: "respuesta",
      settlement: "reconciled",
      costMicroUsd: 40,
    });
    assert.equal(executions, 1);
    assert.deepEqual(calls, ["reserve", "reconciled"]);
    assert.deepEqual(transitions, [{ to: "reconciled", actualUnits: { input_token: 4, output_token: 2 } }]);
  });

  test("un proveedor que no responde se aborta y queda pendiente, aunque alegue no haber ejecutado", async () => {
    const { usage, calls } = setup();
    let aborted = false;
    const result = await usage.withReservation(request({ timeoutMs: 20 }), ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(new ProviderNotExecutedError("not_sent"));
        });
      }),
    );
    assert.equal(result.status, "unknown");
    assert.ok(aborted);
    assert.deepEqual(calls, ["reserve", "pending"]);
  });

  test("un fallo o un corte dejan la reserva pendiente", async () => {
    const { usage, calls } = setup();
    const result = await usage.withReservation(request(), async () => {
      throw new TypeError("fetch failed");
    });
    assert.equal(result.status, "unknown");
    assert.equal((result as { settlement: string }).settlement, "pending");
    assert.deepEqual(calls, ["reserve", "pending"]);
  });

  test("libera solo si consta que no se ejecutó", async () => {
    const { usage, transitions } = setup();
    const result = await usage.withReservation(request(), async () => {
      throw new ProviderNotExecutedError("rejected_by_provider");
    });
    assert.equal(result.status, "not_executed");
    assert.deepEqual(transitions, [{ to: "released", evidence: "rejected_by_provider" }]);
  });

  test("si no puede conciliar, conserva la reserva", async () => {
    const rejected = setup({
      transition: async (_id, transition) =>
        transition.to === "reconciled"
          ? { outcome: "rejected", reason: "invalid_units" }
          : { outcome: "ok", state: transition.to },
    });
    const pending = await rejected.usage.withReservation(request(), ok);
    assert.equal((pending as { settlement: string }).settlement, "pending");

    const down = setup({ transition: () => Promise.reject(new Error("sin conexión")) });
    for (const call of [
      ok,
      async () => Promise.reject(new Error("corte")),
      async () => Promise.reject(new ProviderNotExecutedError("not_sent")),
    ]) {
      const result = await down.usage.withReservation(request(), call);
      assert.equal((result as { settlement: string }).settlement, "reserved");
    }
  });

  test("los registros llevan unidades y estados, nunca contenido, identidad ni secretos", async () => {
    const { usage, logs } = setup();
    await usage.withReservation(request(), async () => ({ value: "CV de persona@example.test", units: UNITS }));
    await usage.withReservation(request(), async () => {
      throw new Error("respuesta de persona@example.test");
    });
    await usage.withReservation(request({ operation: "persona@example.test" }), ok);
    const text = JSON.stringify(logs);
    for (const leaked of ["persona@", "CV", "cuenta-de-prueba", "clave-de-prueba", secret]) {
      assert.ok(!text.includes(leaked), leaked);
    }
    assert.deepEqual(logs[1], { event: "reconciled", operation: "tutor.review", reservationId: "reserva-1", units: UNITS, costMicroUsd: 40 });
  });
});
