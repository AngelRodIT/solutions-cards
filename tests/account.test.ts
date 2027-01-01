import assert from "node:assert/strict";
import { test } from "node:test";
import {
  guestStateFromHistory,
  hasLocalWork,
  historyFromGuestState,
  parseHistory,
} from "../src/lib/account/history.ts";
import { readBackendConfig, readSession, saveHistory } from "../src/lib/account/server.ts";
import {
  createEmptyGuestState,
  createInitialGuestState,
  serializeGuestState,
  transitionGuestState,
} from "../src/lib/practice/index.ts";
import { practicedSampleState, practicedState } from "./db/account/fixtures.ts";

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
