import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccountClient } from "../src/lib/account/client.ts";
import {
  guestStateFromHistory,
  hasLocalWork,
  hasLocalWorkToReplace,
  historyFromGuestState,
  parseHistory,
} from "../src/lib/account/history.ts";
import {
  readBackendConfig,
  readSession,
  saveHistory,
  signOut,
} from "../src/lib/account/server.ts";
import {
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  serializeGuestState,
  transitionGuestState,
} from "../src/lib/practice/index.ts";
import { apply, practicedSampleState, practicedState } from "./db/account/fixtures.ts";

test("la instantánea no incluye CV, vacante completa, borradores ni hechos sin confirmar", () => {
  const state = practicedState();
  const sent = JSON.stringify(historyFromGuestState(state));
  for (const secret of [
    state.cvFileName,
    state.vacancyText.split("\n")[1]!,
    "BORRADOR-QUE-NO-SE-GUARDA",
    "HECHO-PENDIENTE",
  ]) {
    assert.equal(sent.includes(secret), false, secret);
  }
});

test("sin hechos confirmados ni intentos no hay nada que guardar", () => {
  assert.equal(historyFromGuestState(createEmptyGuestState()), null);
});

test("recuperar en un navegador vacío conserva hechos, intentos y repasos", () => {
  for (const state of [practicedState(), practicedSampleState()]) {
    const history = historyFromGuestState(state)!;
    assert.ok(parseHistory(structuredClone(history)));
    const recovered = guestStateFromHistory(history)!;
    const again = historyFromGuestState(recovered)!;
    assert.deepEqual(again.hechos, history.hechos);
    assert.deepEqual(
      again.intentos.map(({ texto, creadoEn, apoyoMaximo }) => ({ texto, creadoEn, apoyoMaximo })),
      history.intentos.map(({ texto, creadoEn, apoyoMaximo }) => ({ texto, creadoEn, apoyoMaximo })),
    );
    assert.equal(recovered.step.kind, "pregunta");
    assert.equal(Object.keys(recovered.nextReviews).length, 1);
  }
});

test("después de recuperar se puede seguir practicando sin repetir identificadores", () => {
  let state = guestStateFromHistory(historyFromGuestState(practicedState())!)!;
  for (const action of [
    { type: "SELECT_SKILL", skill: "presentarse" },
    { type: "UPDATE_DRAFT", draft: "I am a backend developer." },
    { type: "SUBMIT_ATTEMPT", submissionId: "turn-4" },
  ] as const) {
    const result = transitionGuestState(state, action);
    assert.equal(result.valid, true, result.reason);
    state = result.state;
  }
  assert.equal(new Set(state.attempts.map((attempt) => attempt.id)).size, state.attempts.length);
  assert.ok(parseHistory(historyFromGuestState(state)));
});

test("el servidor rechaza campos extra, incoherencias y tamaños excesivos", () => {
  const history = historyFromGuestState(practicedState())!;
  const [fact] = history.hechos;
  const [attempt] = history.intentos;
  for (const invalid of [
    { ...history, owner_id: "otra-persona" },
    { ...history, hechos: [{ ...fact, user_id: "otra-persona" }] },
    { ...history, hechos: [fact, fact] },
    { ...history, hechos: [{ ...fact, texto: "x".repeat(301) }] },
    { ...history, hechos: [{ ...fact, texto: "nulo\u0000" }] },
    { ...history, intentos: [{ ...attempt, texto: "x".repeat(2001) }], repasos: [] },
    { ...history, intentos: [{ ...attempt, creadoEn: "ayer" }], repasos: [] },
    { ...history, intentos: [{ ...attempt, versionHechos: 999 }], repasos: [] },
    { ...history, intentos: [], repasos: history.repasos },
    { ...history, puesto: "a\nb" },
    { ...history, hechos: [], intentos: [], repasos: [] },
    null,
  ]) {
    assert.equal(parseHistory(invalid), null);
  }
});

test("detecta trabajo local antes de sobrescribirlo", () => {
  assert.equal(hasLocalWork(null), false);
  assert.equal(hasLocalWork(serializeGuestState(createEmptyGuestState())), false);
  assert.equal(hasLocalWork(serializeGuestState(createInitialGuestState())), false);
  assert.equal(hasLocalWork(serializeGuestState(practicedState())), true);
  assert.equal(hasLocalWork("{roto"), true);
  assert.equal(hasLocalWork(JSON.stringify({ schemaVersion: 99, state: {} })), true);
});

test("sin backend configurado las rutas responden sin fallar", async () => {
  assert.equal(readBackendConfig({}), null);
  assert.equal(readBackendConfig({ AMPLIFY_BACKEND_URL: "x", AMPLIFY_BACKEND_PUBLISHABLE_KEY: "k" }), null);
  delete process.env.AMPLIFY_BACKEND_URL;
  delete process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  for (const handler of [readSession, saveHistory]) {
    const answer = await handler(new Request("http://app.test/api/cuenta", { method: "POST" }));
    assert.equal(answer.status, 503);
    assert.deepEqual(await answer.json(), { error: "sin_backend" });
  }
});

test("el texto de un hecho descartado o editado después de practicar no sale del navegador", () => {
  for (const change of ["DISCARD_FACT", "EDIT_FACT"] as const) {
    const state = practicedState();
    const fact = state.facts.find((item) => item.status === "confirmado")!;
    const changed = apply(state, [
      change === "DISCARD_FACT"
        ? { type: change, factId: fact.id, discardActiveDraft: true }
        : { type: change, factId: fact.id, text: "Escribí pruebas.", discardActiveDraft: true },
      { type: "ADD_CUSTOM_FACT", text: "Documenté el servicio.", confirmImmediately: true },
    ]);
    const history = historyFromGuestState(changed)!;
    assert.equal(JSON.stringify(history).includes(fact.text), false, change);
    // Lo que la persona escribió sí se guarda.
    assert.deepEqual(
      history.intentos.map((attempt) => attempt.texto),
      state.attempts.map((attempt) => attempt.text),
    );
    assert.ok(parseHistory(history));
  }
});

test("un hecho descartado del ejemplo tampoco sale traducido", () => {
  const state = apply(createInitialGuestState(), [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { type: "PROCEED_TO_SKILLS" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { type: "UPDATE_DRAFT", draft: "I reduced response time." },
    { type: "SUBMIT_ATTEMPT", submissionId: "ejemplo-1" },
    // El ciclo sigue a medias: descartar exige confirmar que se abandona.
    { type: "DISCARD_FACT", factId: "response-time", abandonUnfinishedCycle: true },
  ]);
  const [attempt] = historyFromGuestState(state)!.intentos;
  const derived = JSON.stringify(attempt!.revision);
  for (const text of ["El equipo redujo", "The team reduced"]) {
    assert.equal(derived.includes(text), false, text);
  }
  assert.equal(attempt!.texto, "I reduced response time.");
});

test("el puesto sale sin datos de contacto, aunque la vacante sea de una línea", () => {
  const save = (vacancyText: string) =>
    historyFromGuestState(
      apply(practicedState(), [{ type: "UPDATE_VACANCY", vacancyText }]),
    )!.puesto;
  assert.equal(save("Backend developer | reclutadora.ficticia@example.com"), "Backend developer");
  assert.equal(save("Envía tu CV a reclutadora.ficticia@example.com"), "");
  // El correo se busca antes de recortar a 120 caracteres.
  const long = save(`${"Backend developer ".repeat(6)}reclutadora.ficticia@example.com`);
  assert.equal(long.includes("reclutadora"), false);
});

test("exige el mismo origen con esquema y solo reconoce la cookie de la configuración", async () => {
  process.env.AMPLIFY_BACKEND_URL = "https://backend.example.invalid";
  process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "clave-ficticia";
  const leave = (headers: Record<string, string>) =>
    signOut(
      new Request("http://interno/api/cuenta/salir", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: "{}",
      }),
    );
  for (const [host, origin, status] of [
    ["app.test", "https://app.test", 200],
    ["app.test:443", "https://app.test", 200],
    ["localhost:3000", "http://localhost:3000", 200],
    ["app.test", "http://app.test", 403],
    ["app.test", "https://otro.test", 403],
    ["app.test", "null", 403],
  ] as const) {
    assert.equal((await leave({ host, origin })).status, status, `${host} ${origin}`);
  }
  const forwarded = await leave({
    host: "app.test",
    origin: "https://otro.test",
    "x-forwarded-host": "otro.test",
  });
  assert.equal(forwarded.status, 403);

  // Ni __Secure- ni sin prefijo: no se usan ni se llama al backend.
  const other = await leave({
    host: "app.test",
    origin: "https://app.test",
    cookie: "__Secure-amplifygen3.session_token=x; amplifygen3.session_token=y",
  });
  assert.equal(other.status, 200);
  assert.deepEqual(other.headers.getSetCookie(), []);
  delete process.env.AMPLIFY_BACKEND_URL;
  delete process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
});

test("una respuesta de una sesión anterior se descarta, también si es un error", async () => {
  const pending: ((answer: Response) => void)[] = [];
  const client = createAccountClient(() => new Promise<Response>((resolve) => pending.push(resolve)));
  const ana = { correo: "ana@example.com", cuenta: "a" };
  const beto = { correo: "beto@example.com", cuenta: "b" };
  const reply = (index: number, body: unknown, status = 200) =>
    pending[index]!(new Response(JSON.stringify(body), { status }));

  client.newSession();
  const readAna = client.request("historial", "GET", undefined, ana);
  const saveAna = client.request("historial", "PUT", {}, ana);
  const lostAna = client.request("historial", "GET", undefined, ana);
  client.newSession();
  const readBeto = client.request("historial", "GET", undefined, beto);

  reply(3, { preparaciones: [] });
  assert.deepEqual(await readBeto, { ok: true, data: { preparaciones: [] } });
  reply(0, { preparaciones: [{ caso: "custom" }] });
  reply(1, { error: "cuenta_distinta" }, 409);
  pending[2]!(new Response("sin json", { status: 502 }));
  assert.deepEqual(await Promise.all([readAna, saveAna, lostAna]), [null, null, null]);
});

test("añadir un hecho no recorta la revisión ya guardada del ejemplo", () => {
  const state = practicedSampleState();
  const before = historyFromGuestState(state)!;
  const after = historyFromGuestState(
    apply(state, [
      { type: "ADD_CUSTOM_FACT", text: "Documenté el servicio.", confirmImmediately: true },
    ]),
  )!;
  assert.ok(before.intentos.some((attempt) => attempt.revision.referenceSentenceEn !== ""));
  assert.deepEqual(after.intentos, before.intentos);
});

test("un borrador recién tecleado o unos datos ilegibles cuentan antes de reemplazar", () => {
  const empty = createEmptyGuestState();
  const raw = serializeGuestState(createInitialGuestState());
  const typed = apply(createInitialGuestState(), [
    { type: "UPDATE_VACANCY", vacancyText: "Platform engineer" },
  ]);
  assert.equal(hasLocalWorkToReplace(createInitialGuestState(), raw), false);
  assert.equal(hasLocalWorkToReplace(typed, raw), true);
  assert.equal(hasLocalWorkToReplace(empty, "{roto"), true);
});

test("un historial con intentos de versiones anteriores de los hechos se recupera", () => {
  const own = apply(practicedState(), [
    {
      type: "ADD_CUSTOM_FACT",
      text: "Documenté el servicio de inventario.",
      confirmImmediately: true,
    },
    {
      type: "SELECT_SKILL",
      skill: "presentarse",
      discardActiveDraft: true,
    },
    { type: "UPDATE_DRAFT", draft: "I document services." },
    { type: "SUBMIT_ATTEMPT", submissionId: "later-own" },
  ]);
  const edited = apply(own, [
    {
      type: "EDIT_FACT",
      factId: own.facts.find((fact) => fact.status === "confirmado")!.id,
      text: "Desarrollé una API de pedidos en Go.",
      abandonUnfinishedCycle: true,
    },
  ]);
  const sample = apply(practicedSampleState(), [
    {
      type: "EDIT_FACT",
      factId: "payments-migration",
      text: "Migré los pagos a una API en Node.js.",
    },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { type: "UPDATE_DRAFT", draft: "I migrated the payments API." },
    { type: "SUBMIT_ATTEMPT", submissionId: "later-sample" },
  ]);

  for (const state of [edited, sample]) {
    const history = historyFromGuestState(state)!;
    assert.ok(
      history.intentos.some((item) => item.versionHechos < history.versionHechos),
    );
    const recovered = guestStateFromHistory(history);
    assert.ok(recovered);
    assert.equal(recovered.attempts.length, state.attempts.length);
    assert.equal(
      deserializeGuestState(serializeGuestState(recovered)).status,
      "ok",
    );
    apply(recovered, [{ type: "SELECT_SKILL", skill: "presentarse" }]);
  }
});
