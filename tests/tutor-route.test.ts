import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, test } from "node:test";
import { TUTOR_LIMITS } from "../src/lib/tutor/limits.ts";
import { createTutorPostHandler } from "../src/lib/tutor/route-handler.ts";
import {
  TUTOR_TIP_MESSAGES,
  type TutorConfig,
  type TutorLogEntry,
  type TutorModelProvider,
} from "../src/lib/tutor/types.ts";
import { GUEST_COOKIE_NAME } from "../src/lib/usage/guest-session.ts";
import { createUsageService, type UsageLogEntry } from "../src/lib/usage/service.ts";
import type { Transition, UsageStore } from "../src/lib/usage/store.ts";

const TEST_SECRET = "route-test-secret-".padEnd(48, "r");
const TEST_CONFIG: TutorConfig = {
  region: "us-east-1",
  modelId: "us.amazon.nova-2-lite-v1:0",
};

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    skill: "explicar-proyecto",
    question: "How did you deal with slow queries?",
    confirmedFacts: [
      { id: "f1", attribution: "yo", text: "Agregué índices en PostgreSQL." },
      { id: "f2", attribution: "equipo", text: "El equipo redujo el tiempo de respuesta." },
    ],
    answerText: "I put indexes in PostgreSQL and the team reduced response time.",
    idempotencyKey: "clave-ruta-0001",
    ...overrides,
  };
}

function validModelJson() {
  return JSON.stringify({
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I put indexes in PostgreSQL" },
      { factId: "h2", evidenceFragment: "the team reduced response time" },
    ],
    corrections: [
      {
        before: "I put indexes",
        after: "I added indexes",
        reason: "«Added» es más natural que «put» en contexto técnico.",
      },
    ],
    nextTurnTipCode: "mantener_estructura",
  });
}

function makeRequest(
  body: unknown,
  options: {
    origin?: string | null;
    host?: string;
    contentType?: string;
    cookie?: string;
    rawBody?: string;
  } = {},
): Request {
  const host = options.host ?? "127.0.0.1:3451";
  const headers = new Headers({
    host,
    "content-type": options.contentType ?? "application/json",
  });
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? `http://${host}`);
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  return new Request(`http://${host}/api/tutor`, {
    method: "POST",
    headers,
    body: options.rawBody ?? JSON.stringify(body),
  });
}

function createHarness(options: {
  config?: TutorConfig | null;
  storeOverrides?: Partial<UsageStore>;
  secret?: string | undefined;
  provider?: TutorModelProvider;
  timeoutMs?: number;
  now?: () => Date;
} = {}) {
  let providerCalls = 0;
  let guestRegistrations = 0;
  const transitions: Transition[] = [];
  const usageLogs: UsageLogEntry[] = [];
  const tutorLogs: TutorLogEntry[] = [];
  const afterTasks: Array<() => Promise<unknown> | void> = [];

  const store: UsageStore = {
    async reserve() {
      return { outcome: "created", id: "res-ruta-1", state: "reserved", reserved_microusd: 400 };
    },
    async transition(_id, transition) {
      transitions.push(transition);
      return { outcome: "ok", state: transition.to, actual_microusd: 110 };
    },
    async registerGuestSession() {
      guestRegistrations += 1;
      return { outcome: "created" };
    },
    ...options.storeOverrides,
  };

  const usage = createUsageService({
    store: options.secret === undefined && "secret" in options ? undefined : store,
    secret: "secret" in options ? options.secret : TEST_SECRET,
    now: options.now,
    log: (entry) => usageLogs.push(entry),
  });

  const provider: TutorModelProvider = options.provider ?? {
    mode: "fake",
    async invoke() {
      providerCalls += 1;
      return {
        rawText: validModelJson(),
        stopReason: "tool_use",
        units: { input_token: 300, output_token: 120 },
        latencyMs: 12,
      };
    },
  };

  const handler = createTutorPostHandler({
    usage,
    provider,
    getConfig: () => ("config" in options ? options.config! : TEST_CONFIG),
    scheduleAfter: (task) => afterTasks.push(task),
    timeoutMs: options.timeoutMs,
    log: (entry) => tutorLogs.push(entry),
  });

  return {
    handler,
    getProviderCalls: () => providerCalls,
    getGuestRegistrations: () => guestRegistrations,
    transitions,
    usageLogs,
    tutorLogs,
    afterTasks,
  };
}

describe("criterio 7: ruta POST /api/tutor", () => {
  test("el archivo de ruta Next 16 importa after() de next/server", () => {
    const source = readFileSync(resolve(process.cwd(), "src/app/api/tutor/route.ts"), "utf8");
    assert.match(source, /import\s+\{\s*after\s*\}\s+from\s+["']next\/server["']/);
    assert.match(source, /after\(task\)/);
  });

  test("exige mismo origen, content-type JSON, tamaño acotado y esquema estricto", async () => {
    const { handler, getProviderCalls } = createHarness();

    assert.equal((await handler(makeRequest(validBody(), { origin: null }))).status, 403);
    assert.equal(
      (await handler(makeRequest(validBody(), { origin: "https://otro-sitio.example.test", host: "app.example.test" }))).status,
      403,
    );
    assert.equal(
      (await handler(makeRequest(validBody(), { origin: "http://app.example.test", host: "app.example.test" }))).status,
      403,
    );
    assert.equal((await handler(makeRequest(validBody(), { contentType: "text/plain" }))).status, 415);
    assert.equal(
      (
        await handler(
          makeRequest(null, { rawBody: JSON.stringify({ ...validBody(), answerText: "x".repeat(TUTOR_LIMITS.maxRequestBodyBytes + 100) }) }),
        )
      ).status,
      413,
    );
    assert.equal(
      (await handler(makeRequest(validBody({ personName: "Daniela Ríos", cvText: "CV" })))).status,
      400,
    );

    const missingKeyBody = validBody();
    delete (missingKeyBody as Record<string, unknown>).idempotencyKey;
    assert.equal((await handler(makeRequest(missingKeyBody))).status, 400);
    assert.equal(getProviderCalls(), 0);
  });

  test("admite respuesta de 2000 caracteres y hechos de 300 con texto multibyte dentro del límite HTTP", async () => {
    const { handler, getProviderCalls } = createHarness();
    const fact300 = "Agregué índices en PostgreSQL y optimicé consultas con acentos áéíóúñ. ".repeat(5).slice(0, 300);
    const answer2000 =
      "I put indexes in PostgreSQL and the team reduced response time. Explicación con áéíóúñ. "
        .repeat(25)
        .slice(0, 2000);

    const payload = validBody({
      confirmedFacts: [
        { id: "f1", attribution: "yo", text: fact300 },
        { id: "f2", attribution: "equipo", text: "El equipo redujo el tiempo de respuesta." },
      ],
      answerText: answer2000,
      idempotencyKey: "clave-multibyte-01",
    });
    const init = await handler(makeRequest(payload));
    assert.equal(init.status, 401);
    const cookiePair = (init.headers.get("set-cookie") ?? "").split(";")[0]!;

    const res = await handler(makeRequest(payload, { cookie: cookiePair }));
    assert.equal(res.status, 200);
    assert.equal(getProviderCalls(), 1);
  });

  test("sin configuración responde 503 no_disponible sin detalles internos ni llamadas al proveedor", async () => {
    const noBedrock = createHarness({ config: null });
    const res1 = await noBedrock.handler(makeRequest(validBody()));
    assert.equal(res1.status, 503);
    assert.equal(res1.headers.get("cache-control"), "no-store");
    const json1 = (await res1.json()) as { ok: boolean; status: string };
    assert.equal(json1.ok, false);
    assert.equal(json1.status, "no_disponible");
    assert.ok(!JSON.stringify(json1).includes("BEDROCK"));
    assert.equal(noBedrock.getProviderCalls(), 0);

    const noUsage = createHarness({ secret: undefined });
    const res2 = await noUsage.handler(makeRequest(validBody()));
    assert.equal(res2.status, 503);
    assert.equal(noUsage.getProviderCalls(), 0);
  });

  test("primera visita o cookie inválida/caducada devuelve 401 sesion_iniciada sin llamar al modelo y el reenvío devuelve correctedAnswer y consejo fijo", async () => {
    let nowMs = Date.UTC(2026, 0, 1, 12, 0, 0);
    const { handler, getProviderCalls, getGuestRegistrations, usageLogs, tutorLogs } = createHarness({
      now: () => new Date(nowMs),
    });

    const [first, concurrent] = await Promise.all([
      handler(makeRequest(validBody({ idempotencyKey: "clave-primera-01" }))),
      handler(makeRequest(validBody({ idempotencyKey: "clave-primera-01" }))),
    ]);
    assert.equal(first.status, 401);
    assert.equal(concurrent.status, 401);
    const setCookie = first.headers.get("set-cookie") ?? "";
    assert.ok(setCookie.startsWith(`${GUEST_COOKIE_NAME}=`));
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("Secure"));
    assert.ok(setCookie.includes("SameSite=Lax"));
    assert.equal(getGuestRegistrations(), 2);
    assert.equal(getProviderCalls(), 0);

    const tampered = await handler(
      makeRequest(validBody({ idempotencyKey: "clave-primera-01" }), {
        cookie: `${GUEST_COOKIE_NAME}=v1.manipulada.9999999999.firma`,
      }),
    );
    assert.equal(tampered.status, 401);
    assert.equal(getProviderCalls(), 0);

    const cookiePair = setCookie.split(";")[0]!;
    const second = await handler(
      makeRequest(validBody({ idempotencyKey: "clave-primera-01" }), { cookie: cookiePair }),
    );
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("set-cookie"), null);
    const secondJson = (await second.json()) as {
      ok: boolean;
      status: string;
      review: {
        communicatedIdeas: Array<{ factId: string; idea: string }>;
        corrections: Array<{ before: string; after: string; reason: string; tipo: string }>;
        correctedAnswer: string | null;
        hasVocabularySuggestions: boolean;
        nextTurnTipCode: string | null;
        nextTurnTip: string | null;
        tipOmitted: boolean;
      };
    };
    assert.equal(secondJson.ok, true);
    assert.equal(secondJson.status, "revisada");
    assert.equal(secondJson.review.communicatedIdeas[0]?.factId, "f1");
    assert.equal(secondJson.review.communicatedIdeas[0]?.idea, "Agregué índices en PostgreSQL.");
    assert.equal(secondJson.review.corrections[0]?.tipo, "vocabulario");
    assert.equal(secondJson.review.hasVocabularySuggestions, true);
    assert.equal(secondJson.review.correctedAnswer, null);
    assert.equal(secondJson.review.nextTurnTipCode, "mantener_estructura");
    assert.equal(secondJson.review.nextTurnTip, TUTOR_TIP_MESSAGES.mantener_estructura);
    assert.equal(secondJson.review.tipOmitted, false);
    assert.equal(getProviderCalls(), 1);

    nowMs += 45 * 24 * 60 * 60 * 1000;
    const expired = await handler(
      makeRequest(validBody({ idempotencyKey: "clave-caducada-01" }), { cookie: cookiePair }),
    );
    assert.equal(expired.status, 401);
    assert.equal(getProviderCalls(), 1);

    const allLogs = JSON.stringify({ usageLogs, tutorLogs });
    for (const sensitive of [
      "Agregué índices en PostgreSQL",
      "I put indexes in PostgreSQL",
      TEST_SECRET,
      cookiePair,
    ]) {
      assert.ok(!allLogs.includes(sensitive), `Dato sensible filtrado en logs: ${sensitive}`);
    }
  });

  test("mantiene vivo el proceso mediante scheduleAfter/after() hasta que termine lateSettlement", async () => {
    let releaseProvider!: () => void;
    const providerGate = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });

    const slowProvider: TutorModelProvider = {
      mode: "fake",
      async invoke() {
        await providerGate;
        return {
          rawText: validModelJson(),
          stopReason: "tool_use",
          units: { input_token: 310, output_token: 115 },
          latencyMs: 90,
        };
      },
    };

    const { handler, afterTasks, transitions } = createHarness({
      provider: slowProvider,
      timeoutMs: 15,
    });

    const init = await handler(makeRequest(validBody({ idempotencyKey: "clave-late-0001" })));
    const cookiePair = (init.headers.get("set-cookie") ?? "").split(";")[0]!;

    const response = await handler(
      makeRequest(validBody({ idempotencyKey: "clave-late-0001" }), { cookie: cookiePair }),
    );
    assert.equal(response.status, 503);
    assert.equal(afterTasks.length, 1);
    assert.deepEqual(transitions, [{ to: "pending" }]);

    releaseProvider();
    const settlement = await afterTasks[0]!();
    assert.equal(settlement, "reconciled");
    assert.deepEqual(transitions, [
      { to: "pending" },
      { to: "reconciled", actualUnits: { input_token: 310, output_token: 115 } },
    ]);
  });

  test("sin contenido útil devuelve status sin_contenido con correctedAnswer null y tipOmitted true sin reintento", async () => {
    let calls = 0;
    const emptyProvider: TutorModelProvider = {
      mode: "fake",
      async invoke() {
        calls += 1;
        return {
          rawText: JSON.stringify({
            communicatedIdeas: [],
            corrections: [
              { before: "PostgreSQL", after: "Oracle", reason: "Cambia tecnología." },
            ],
            nextTurnTipCode: "codigo_desconocido",
          }),
          stopReason: "tool_use",
          units: { input_token: 280, output_token: 70 },
          latencyMs: 9,
        };
      },
    };
    const { handler } = createHarness({ provider: emptyProvider });
    const init = await handler(makeRequest(validBody({ idempotencyKey: "clave-empty-api-1" })));
    const cookie = (init.headers.get("set-cookie") ?? "").split(";")[0]!;
    const res = await handler(
      makeRequest(validBody({ idempotencyKey: "clave-empty-api-1" }), { cookie }),
    );
    assert.equal(res.status, 200);
    assert.equal(calls, 1);
    const json = (await res.json()) as {
      ok: boolean;
      status: string;
      review: { correctedAnswer: string | null; nextTurnTipCode: string | null; tipOmitted: boolean };
    };
    assert.equal(json.ok, true);
    assert.equal(json.status, "sin_contenido");
    assert.equal(json.review.correctedAnswer, null);
    assert.equal(json.review.nextTurnTipCode, null);
    assert.equal(json.review.tipOmitted, true);
  });
});
