import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  guestStateFromHistory,
  historyFromGuestState,
} from "../src/lib/account/history.ts";
import {
  AGENT_FAULT_TYPE_LABEL,
  EXAMPLE_SUMMARY,
  MAX_SAVED_AGENT_FAULTS,
  buildAgentContext,
  compareAgentFaultAnswer,
  extractFaultKeywords,
  getAgentPracticeVisibility,
  getChosenFaults,
  parseSummary,
  type ChosenFault,
} from "../src/lib/agent-handoff/index.ts";
import {
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  evaluateAgentFaultReview,
  executeAtomicGuestTransition,
  hasUserWorkToLose,
  hasWorkToLoseOnReplaceCv,
  listAppKeys,
  listEvaluatedAgentFaults,
  maxSupportLevel,
  openGuestStore,
  readGuestStoreMemory,
  replaceStoredGuestState,
  serializeGuestState,
  summarizeWrittenProgress,
  transitionGuestState,
  type Clock,
  type GuestAction,
  type GuestPracticeState,
  type StorageLike,
  type WebLocksLike,
} from "../src/lib/practice/index.ts";

function memoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

function queuedLocks(): WebLocksLike {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
      const run = tail.then(callback);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}

function localClock(
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
): Clock {
  let tick = 0;
  return () => {
    tick += 1;
    return new Date(year, month - 1, day, hour, minute, tick);
  };
}

function apply(
  state: GuestPracticeState,
  actions: readonly GuestAction[],
  clock: Clock,
): GuestPracticeState {
  return actions.reduce((current, action) => {
    const result = transitionGuestState(current, action, { clock });
    assert.equal(result.valid, true, `${action.type}: ${result.reason}`);
    return result.state;
  }, state);
}

function exampleChosen(state: GuestPracticeState): readonly ChosenFault[] {
  const parsed = parseSummary(EXAMPLE_SUMMARY);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    throw new Error("unreachable");
  }
  const context = buildAgentContext(state);
  return getChosenFaults(
    parsed.faults,
    new Set(parsed.faults.map((fault) => fault.id)),
    context.facts,
    "ejemplo",
  );
}

test("guarda fallos elegidos sin duplicar por identificador de contenido y conserva el calendario existente", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const initial = createInitialGuestState();
  const chosen = exampleChosen(initial);
  assert.equal(chosen.length, 4);

  // Guardar los 4 fallos del ejemplo
  const saved = apply(
    initial,
    [{ type: "SAVE_AGENT_FAULTS", faults: chosen }],
    day0,
  );
  assert.equal(saved.agentFaults?.length, 4);
  for (const fault of saved.agentFaults!) {
    assert.equal(fault.intervalDays, 1);
    assert.equal(fault.dueDate, "2026-01-19");
    assert.equal(fault.scheduledDay, "2026-01-18");
    assert.equal(fault.modality, "escrito");
    assert.equal(fault.reviewCount, 0);
  }

  // Avanzar el primer fallo a 3 días en el día 1
  const day1 = localClock(2026, 1, 19, 10, 0);
  const firstId = chosen[0]!.id;
  const advanced = apply(
    saved,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: firstId,
        submissionId: "sub-day-1",
        answer: chosen[0]!.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    day1,
  );
  assert.equal(
    advanced.agentFaults?.find((item) => item.id === firstId)?.intervalDays,
    3,
  );

  // Volver a pegar el mismo resumen con cambios menores de formato: mismo id, sin duplicar ni reiniciar calendario
  const variant = parseSummary(`SOLUTIONS-CARDS 1
- **DIJE:** “i migrate the payment service to a node.js api”
- **MEJOR:** I migrated the payment service to a Node.js API.
- **POR QUÉ:** Otra explicación distinta.
- **TIPO:** GRAMATICA`);
  assert.equal(variant.ok, true);
  if (!variant.ok) throw new Error("unreachable");
  assert.equal(variant.faults[0]?.id, firstId);

  const rePasted = getChosenFaults(
    variant.faults,
    new Set([firstId]),
    buildAgentContext(advanced).facts,
    "pegado",
  );
  const afterDuplicate = apply(
    advanced,
    [{ type: "SAVE_AGENT_FAULTS", faults: [rePasted[0]!, rePasted[0]!] }],
    localClock(2026, 1, 20, 9, 0),
  );
  assert.equal(afterDuplicate.agentFaults?.length, 4);
  const preserved = afterDuplicate.agentFaults!.find(
    (item) => item.id === firstId,
  )!;
  assert.equal(preserved.intervalDays, 3);
  assert.equal(preserved.dueDate, "2026-01-22");
  assert.equal(preserved.reviewCount, 1);
});

test("repasos escritos de fallos del agente siguen los intervalos 1, 3 y 7 días y son idempotentes", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const initial = createInitialGuestState();
  const [fault] = exampleChosen(initial);
  assert.ok(fault);

  let state = apply(
    initial,
    [{ type: "SAVE_AGENT_FAULTS", faults: [fault] }],
    day0,
  );

  const getFault = (s: GuestPracticeState) =>
    s.agentFaults!.find((item) => item.id === fault.id)!;

  // Mismo día (18 ene) sin pistas -> se mantiene en 1 día (due 19 ene)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-0",
        answer: fault.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 1, 18, 18, 0),
  );
  assert.equal(getFault(state).intervalDays, 1);
  assert.equal(getFault(state).dueDate, "2026-01-19");
  assert.equal(getFault(state).progression, "maintained_same_day");
  assert.equal(getFault(state).reviewCount, 1);

  // Reenvío del mismo submissionId -> rechazado, no cambia nada
  const duplicate = transitionGuestState(
    state,
    {
      type: "RECORD_AGENT_FAULT_REVIEW",
      faultId: fault.id,
      submissionId: "sub-0",
      answer: fault.better,
      maxSupportSeen: "sin-pistas",
    },
    { clock: localClock(2026, 1, 19, 10, 0) },
  );
  assert.equal(duplicate.valid, false);
  assert.equal(duplicate.reason, "duplicate_submission");
  assert.equal(getFault(duplicate.state).intervalDays, 1);

  // Día 1 (19 ene) sin pistas -> avanza 1 -> 3 (due 22 ene)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-1",
        answer: fault.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 1, 19, 9, 0),
  );
  assert.equal(getFault(state).intervalDays, 3);
  assert.equal(getFault(state).dueDate, "2026-01-22");
  assert.equal(getFault(state).progression, "advanced");
  assert.equal(getFault(state).recommendedSupport, "sin-pistas");

  // Día 4 (22 ene) con palabras clave -> mantiene 3 días (due 25 ene)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-2",
        answer: fault.better,
        maxSupportSeen: "palabras-clave",
      },
    ],
    localClock(2026, 1, 22, 11, 0),
  );
  assert.equal(getFault(state).intervalDays, 3);
  assert.equal(getFault(state).dueDate, "2026-01-25");
  assert.equal(getFault(state).progression, "maintained_keywords");

  // Día 7 (25 ene) sin pistas -> avanza 3 -> 7 (due 1 feb)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-3",
        answer: fault.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 1, 25, 11, 0),
  );
  assert.equal(getFault(state).intervalDays, 7);
  assert.equal(getFault(state).dueDate, "2026-02-01");
  assert.equal(getFault(state).progression, "advanced");

  // Día 14 (1 feb) sin pistas -> mantiene tope 7 días (due 8 feb)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-4",
        answer: fault.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 2, 1, 11, 0),
  );
  assert.equal(getFault(state).intervalDays, 7);
  assert.equal(getFault(state).dueDate, "2026-02-08");
  assert.equal(getFault(state).progression, "maintained_max");

  // Día 15 (2 feb) con frase completa -> vuelve a 1 día (due 3 feb)
  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: fault.id,
        submissionId: "sub-5",
        answer: fault.better,
        maxSupportSeen: "frase-completa",
      },
    ],
    localClock(2026, 2, 2, 11, 0),
  );
  assert.equal(getFault(state).intervalDays, 1);
  assert.equal(getFault(state).dueDate, "2026-02-03");
  assert.equal(getFault(state).progression, "reset_full_sentence");
  assert.equal(getFault(state).recommendedSupport, "palabras-clave");

  // Evaluación de vencimiento según la fecha actual
  assert.equal(
    evaluateAgentFaultReview(getFault(state), new Date(2026, 1, 2, 15, 0))
      .dueState,
    "due_tomorrow",
  );
  assert.equal(
    evaluateAgentFaultReview(getFault(state), new Date(2026, 1, 3, 10, 0))
      .dueState,
    "due_today",
  );
  assert.equal(
    evaluateAgentFaultReview(getFault(state), new Date(2026, 1, 5, 10, 0))
      .dueState,
    "overdue",
  );
});

test("nunca crea ni cambia hechos ni cuenta como práctica oral y muestra «según tu agente»", () => {
  for (const label of Object.values(AGENT_FAULT_TYPE_LABEL)) {
    assert.match(label, /según tu agente/i);
  }

  const day0 = localClock(2026, 1, 18, 10, 0);
  const initial = createInitialGuestState();
  const factsBefore = structuredClone(initial.facts);
  const versionBefore = initial.factsVersion;

  const parsed = parseSummary(`SOLUTIONS-CARDS 1
DIJE: queries
MEJOR: queries
POR QUÉ: Sonó como «qu-eries»; prueba con «KWIR-iz».
TIPO: pronunciación
FALTÓ: Lideré un equipo de 40 personas en la nube.

DIJE: I work like backend developer since 2021.
MEJOR: I have worked as a backend developer since 2021.
POR QUÉ: Usa have worked y as.
TIPO: claridad
FALTÓ: Las consultas eran lentas y añadí índices en PostgreSQL.`);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error("unreachable");

  const chosen = getChosenFaults(
    parsed.faults,
    new Set(parsed.faults.map((f) => f.id)),
    buildAgentContext(initial).facts,
    "pegado",
  );

  let state = apply(
    initial,
    [{ type: "SAVE_AGENT_FAULTS", faults: chosen }],
    day0,
  );
  // Practicar incluso el fallo de pronunciación
  const pronFault = state.agentFaults!.find(
    (item) => item.type === "pronunciacion",
  )!;
  assert.equal(pronFault.modality, "escrito");
  assert.equal(pronFault.factId, undefined);

  state = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: pronFault.id,
        submissionId: "pron-1",
        answer: "queries",
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 1, 19, 10, 0),
  );

  assert.deepEqual(state.facts, factsBefore);
  assert.equal(state.factsVersion, versionBefore);
  assert.equal(state.attempts.length, 0);
  assert.deepEqual(state.nextReviews, {});
  const writtenSummary = summarizeWrittenProgress(
    state.attempts,
    state.factsVersion,
  );
  assert.equal(writtenSummary.oralStatus, "pendiente");
  assert.equal(writtenSummary.totalAttempts, 0);
  assert.equal(
    state.agentFaults!.every((item) => item.modality === "escrito"),
    true,
  );
});

test("se pueden borrar uno a uno, todos a la vez y también con «Borrar mis datos»", async () => {
  const storage = memoryStorage();
  const locks = queuedLocks();
  const day0 = localClock(2026, 1, 18, 10, 0);
  const chosen = exampleChosen(createInitialGuestState());

  let memory = openGuestStore(storage);
  let outcome = await executeAtomicGuestTransition(
    storage,
    memory,
    { type: "SAVE_AGENT_FAULTS", faults: chosen },
    { locks, fence: null, deps: { clock: day0 } },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(outcome.state.agentFaults?.length, 4);
  // Los fallos del agente se conservan al reemplazar preparación/CV, así que por sí solos no se pierden
  assert.equal(hasUserWorkToLose(outcome.state), false);
  assert.equal(hasWorkToLoseOnReplaceCv(outcome.state), false);

  // Borrar uno
  outcome = await executeAtomicGuestTransition(
    storage,
    outcome,
    { type: "DELETE_AGENT_FAULT", faultId: chosen[0]!.id },
    { locks, fence: null, deps: { clock: day0 } },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(outcome.state.agentFaults?.length, 3);
  assert.equal(
    outcome.state.agentFaults?.some((item) => item.id === chosen[0]!.id),
    false,
  );

  // Borrar todos los fallos del agente conserva los hechos del estado
  const factsBeforeClear = outcome.state.facts;
  outcome = await executeAtomicGuestTransition(
    storage,
    outcome,
    { type: "CLEAR_AGENT_FAULTS" },
    { locks, fence: null, deps: { clock: day0 } },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(outcome.state.agentFaults?.length, 0);
  assert.deepEqual(outcome.state.facts, factsBeforeClear);

  // Guardar otra vez y borrar todo con CLEAR_ALL_DATA («Borrar mis datos»)
  outcome = await executeAtomicGuestTransition(
    storage,
    outcome,
    { type: "SAVE_AGENT_FAULTS", faults: chosen.slice(0, 2) },
    { locks, fence: null, deps: { clock: day0 } },
  );
  assert.equal(outcome.state.agentFaults?.length, 2);

  outcome = await executeAtomicGuestTransition(
    storage,
    outcome,
    { type: "CLEAR_ALL_DATA" },
    { locks, fence: null, deps: { clock: day0 } },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(outcome.state.agentFaults?.length, 0);
  assert.deepEqual(listAppKeys(storage), []);

  memory = readGuestStoreMemory(storage);
  assert.equal(memory.state.agentFaults?.length, 0);
});

test("datos guardados por main siguen cargando y rechaza fallos corruptos o duplicados", () => {
  const fixturePath = new URL(
    "./fixtures/origin-main-history.json",
    import.meta.url,
  );
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    readonly guestEnvelope: unknown;
  };
  const loadedMain = deserializeGuestState(
    JSON.stringify(fixture.guestEnvelope),
  );
  assert.equal(loadedMain.status, "ok");
  if (loadedMain.status !== "ok") throw new Error("unreachable");
  assert.deepEqual(loadedMain.state.agentFaults, []);

  // Round-trip de estado con fallos guardados y repasados
  const day0 = localClock(2026, 1, 18, 10, 0);
  const chosen = exampleChosen(loadedMain.state);
  const withFaults = apply(
    loadedMain.state,
    [
      { type: "SAVE_AGENT_FAULTS", faults: chosen.slice(0, 2) },
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: chosen[0]!.id,
        submissionId: "rt-1",
        answer: chosen[0]!.better,
        maxSupportSeen: "palabras-clave",
      },
    ],
    day0,
  );
  const reloaded = deserializeGuestState(serializeGuestState(withFaults));
  assert.equal(reloaded.status, "ok");
  if (reloaded.status !== "ok") throw new Error("unreachable");
  assert.deepEqual(reloaded.state.agentFaults, withFaults.agentFaults);

  // Datos corruptos: modalidad oral, intervalo inválido o duplicado por id
  const baseFault = withFaults.agentFaults![0]!;
  const corruptCases: readonly unknown[] = [
    { ...baseFault, modality: "oral" },
    { ...baseFault, intervalDays: 5 },
    { ...baseFault, id: "no-valido" },
    { ...baseFault, dueDate: "2026-02-30" },
    { ...baseFault, appliedSubmissionIds: ["rt-1", "rt-1"], reviewCount: 2 },
    { ...baseFault, appliedSubmissionIds: ["rt-1", "rt-2"], reviewCount: 1 },
  ];
  for (const badFault of corruptCases) {
    const raw = JSON.stringify({
      schemaVersion: GUEST_SCHEMA_VERSION,
      state: { ...withFaults, agentFaults: [badFault] },
    });
    assert.equal(deserializeGuestState(raw).status, "corrupt");
  }

  // Duplicados por id en almacenamiento -> corrupto
  const dupRaw = JSON.stringify({
    schemaVersion: GUEST_SCHEMA_VERSION,
    state: { ...withFaults, agentFaults: [baseFault, baseFault] },
  });
  assert.equal(deserializeGuestState(dupRaw).status, "corrupt");
});

test("escritura concurrente entre pestañas con el almacén existente conserva cambios sin duplicar", async () => {
  const chosen = exampleChosen(createInitialGuestState());
  const day0 = localClock(2026, 1, 18, 10, 0);

  for (const useLocks of [true, false] as const) {
    const storage = memoryStorage();
    const locks = useLocks ? queuedLocks() : null;
    storage.setItem(
      GUEST_STORAGE_KEY,
      serializeGuestState(createInitialGuestState()),
    );

    const tabA = openGuestStore(storage);
    const tabB = openGuestStore(storage);

    // Ambas pestañas guardan fallos en paralelo (con uno solapado)
    const [resA, resB] = await Promise.all([
      executeAtomicGuestTransition(
        storage,
        tabA,
        { type: "SAVE_AGENT_FAULTS", faults: [chosen[0]!, chosen[1]!] },
        { locks, fence: null, ownerId: "tab-a", deps: { clock: day0 } },
      ),
      executeAtomicGuestTransition(
        storage,
        tabB,
        { type: "SAVE_AGENT_FAULTS", faults: [chosen[1]!, chosen[2]!] },
        { locks, fence: null, ownerId: "tab-b", deps: { clock: day0 } },
      ),
    ]);

    assert.equal(resA.result.valid, true);
    assert.equal(resB.result.valid, true);
    const afterSave = readGuestStoreMemory(storage);
    assert.equal(afterSave.state.agentFaults?.length, 3);
    assert.deepEqual(
      new Set(afterSave.state.agentFaults!.map((item) => item.id)),
      new Set([chosen[0]!.id, chosen[1]!.id, chosen[2]!.id]),
    );

    // Pestaña A repasa el fallo 0 y pestaña B borra el fallo 2 a la vez
    const day1 = localClock(2026, 1, 19, 10, 0);
    const [revA, delB] = await Promise.all([
      executeAtomicGuestTransition(
        storage,
        afterSave,
        {
          type: "RECORD_AGENT_FAULT_REVIEW",
          faultId: chosen[0]!.id,
          submissionId: "concurrent-1",
          answer: chosen[0]!.better,
          maxSupportSeen: "sin-pistas",
        },
        { locks, fence: null, ownerId: "tab-a", deps: { clock: day1 } },
      ),
      executeAtomicGuestTransition(
        storage,
        afterSave,
        { type: "DELETE_AGENT_FAULT", faultId: chosen[2]!.id },
        { locks, fence: null, ownerId: "tab-b", deps: { clock: day1 } },
      ),
    ]);

    assert.equal(revA.result.valid, true);
    assert.equal(delB.result.valid, true);
    const finalMemory = readGuestStoreMemory(storage);
    assert.equal(finalMemory.state.agentFaults?.length, 2);
    assert.equal(
      finalMemory.state.agentFaults!.find((item) => item.id === chosen[0]!.id)
        ?.intervalDays,
      3,
    );
    assert.equal(
      finalMemory.state.agentFaults!.some((item) => item.id === chosen[2]!.id),
      false,
    );
  }
});

test("respeta el tope de fallos guardados y ordena los repasos evaluados por vencimiento", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  let state = createEmptyGuestState();

  const generated: ChosenFault[] = [];
  for (let index = 0; index <= MAX_SAVED_AGENT_FAULTS; index += 1) {
    const parsed = parseSummary(`SOLUTIONS-CARDS 1
DIJE: I build service ${index}
MEJOR: I built service ${index}
POR QUÉ: Va en pasado.
TIPO: gramática`);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) throw new Error("unreachable");
    generated.push({ ...parsed.faults[0]!, origin: "pegado" });
  }

  state = apply(
    state,
    [{ type: "SAVE_AGENT_FAULTS", faults: generated.slice(0, MAX_SAVED_AGENT_FAULTS) }],
    day0,
  );
  assert.equal(state.agentFaults?.length, MAX_SAVED_AGENT_FAULTS);

  // Al límite, añadir uno nuevo falla con agent_faults_limit
  const overflow = transitionGuestState(
    state,
    { type: "SAVE_AGENT_FAULTS", faults: [generated[MAX_SAVED_AGENT_FAULTS]!] },
    { clock: day0 },
  );
  assert.equal(overflow.valid, false);
  assert.equal(overflow.reason, "agent_faults_limit");

  // Re-guardar uno existente en el límite no falla ni duplica
  const dupAtLimit = transitionGuestState(
    state,
    { type: "SAVE_AGENT_FAULTS", faults: [generated[0]!] },
    { clock: day0 },
  );
  assert.equal(dupAtLimit.valid, true);
  assert.equal(dupAtLimit.state.agentFaults?.length, MAX_SAVED_AGENT_FAULTS);

  // Ordenar evaluados por fecha de vencimiento
  const advanced = apply(
    state,
    [
      {
        type: "RECORD_AGENT_FAULT_REVIEW",
        faultId: generated[0]!.id,
        submissionId: "ord-1",
        answer: generated[0]!.better,
        maxSupportSeen: "sin-pistas",
      },
    ],
    localClock(2026, 1, 19, 10, 0),
  );
  const sorted = listEvaluatedAgentFaults(
    advanced.agentFaults,
    new Date(2026, 0, 19, 12, 0),
  );
  assert.equal(sorted[0]?.dueState, "due_today");
  assert.equal(sorted.at(-1)?.fault.id, generated[0]!.id);
  assert.equal(sorted.at(-1)?.intervalDays, 3);
});

test("pistas de palabras clave y comparación escrita funcionan con frases y pronunciación", () => {
  const sentenceKeywords = extractFaultKeywords(
    "I migrated the payment service to a Node.js API.",
  );
  assert.deepEqual(sentenceKeywords, [
    "migrated",
    "payment",
    "service",
    "Node.js",
    "API",
  ]);

  const singleWordKeywords = extractFaultKeywords("queries");
  assert.deepEqual(singleWordKeywords, ["q…s (7 letras)"]);

  assert.equal(
    compareAgentFaultAnswer("i migrated the payment service to a node.js api", {
      said: "I migrate the payment service to a Node.js API.",
      better: "I migrated the payment service to a Node.js API.",
    }),
    "matches_better",
  );
  assert.equal(
    compareAgentFaultAnswer("I migrate the payment service to a Node.js API", {
      said: "I migrate the payment service to a Node.js API.",
      better: "I migrated the payment service to a Node.js API.",
    }),
    "matches_said",
  );
  assert.equal(
    compareAgentFaultAnswer("I moved the billing API to Node.js.", {
      said: "I migrate the payment service to a Node.js API.",
      better: "I migrated the payment service to a Node.js API.",
    }),
    "different",
  );
  // Cuando DIJE === MEJOR (pronunciación), escribir la palabra cuenta como coincidencia
  assert.equal(
    compareAgentFaultAnswer("queries", {
      said: "queries",
      better: "queries",
    }),
    "matches_better",
  );
});

test("los fallos del agente se conservan en /sin-cv, carga/regeneración de CV, ejemplo y recuperación de cuenta", async () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const chosen = exampleChosen(createInitialGuestState());
  const savedOne = chosen.slice(0, 1);

  const baseWithOnlyFault = apply(
    createEmptyGuestState(),
    [{ type: "SAVE_AGENT_FAULTS", faults: savedOne }],
    day0,
  );

  // 1. /sin-cv (SUBMIT_GUIDED_ANSWERS) con un fallo guardado como único trabajo
  const onlyFault = apply(
    baseWithOnlyFault,
    [
      {
        type: "UPDATE_GUIDED_ANSWER",
        index: 0,
        text: "Migré un servicio de pagos de un monolito a Node.js.",
      },
    ],
    day0,
  );
  const afterSinCv = apply(
    onlyFault,
    [{ type: "SUBMIT_GUIDED_ANSWERS" }],
    day0,
  );
  assert.deepEqual(afterSinCv.agentFaults, baseWithOnlyFault.agentFaults);

  // 2. /sin-cv (SUBMIT_GUIDED_ANSWERS) reemplazando trabajo previo confirmado
  const afterSinCvReplace = apply(
    afterSinCv,
    [
      { type: "CONFIRM_FACT", factId: afterSinCv.facts[0]!.id },
      {
        type: "UPDATE_GUIDED_ANSWER",
        index: 1,
        text: "Añadí índices en PostgreSQL para acelerar consultas lentas.",
      },
      { type: "SUBMIT_GUIDED_ANSWERS", confirmReplaceWork: true },
    ],
    day0,
  );
  assert.deepEqual(afterSinCvReplace.agentFaults, baseWithOnlyFault.agentFaults);

  // 3. Cargar CV (LOAD_CV_PREPARATION) con un fallo guardado como único trabajo
  const afterCvFromOnlyFault = apply(
    baseWithOnlyFault,
    [
      {
        type: "LOAD_CV_PREPARATION",
        fileName: "cv.pdf",
        pages: [
          {
            pageNumber: 1,
            text: "Experiencia\nMigré el servicio de pagos a Node.js y añadí índices en PostgreSQL.",
          },
        ],
      },
    ],
    day0,
  );
  assert.deepEqual(afterCvFromOnlyFault.agentFaults, baseWithOnlyFault.agentFaults);

  // 4. Reemplazar CV existente (LOAD_CV_PREPARATION con confirmReplaceWork)
  const afterCvReplace = apply(
    afterCvFromOnlyFault,
    [
      {
        type: "LOAD_CV_PREPARATION",
        fileName: "cv-v2.pdf",
        pages: [
          {
            pageNumber: 1,
            text: "Experiencia\nOptimicé las consultas de inventario con índices compuestos.",
          },
        ],
        confirmReplaceWork: true,
      },
    ],
    day0,
  );
  assert.deepEqual(afterCvReplace.agentFaults, baseWithOnlyFault.agentFaults);

  // 5. Regenerar hechos del CV (PROPOSE_FACTS_FROM_CV)
  const afterProposeCv = apply(
    afterCvReplace,
    [
      {
        type: "UPDATE_CV_PAGE_TEXT",
        pageNumber: 1,
        text: "Experiencia\nAutomaticé los despliegues con GitHub Actions y pruebas automáticas.",
      },
      { type: "PROPOSE_FACTS_FROM_CV", confirmReplaceWork: true },
    ],
    day0,
  );
  assert.deepEqual(afterProposeCv.agentFaults, baseWithOnlyFault.agentFaults);

  // 6. Cambiar al caso de ejemplo (SWITCH_TO_SAMPLE_CASE), solo con fallo y reemplazando trabajo previo
  const afterSampleFromOnlyFault = apply(
    baseWithOnlyFault,
    [{ type: "SWITCH_TO_SAMPLE_CASE" }],
    day0,
  );
  assert.equal(afterSampleFromOnlyFault.caseId, "daniela-rios");
  assert.deepEqual(
    afterSampleFromOnlyFault.agentFaults,
    baseWithOnlyFault.agentFaults,
  );

  const afterSampleReplace = apply(
    afterProposeCv,
    [{ type: "SWITCH_TO_SAMPLE_CASE", confirmReplaceWork: true }],
    day0,
  );
  assert.equal(afterSampleReplace.caseId, "daniela-rios");
  assert.deepEqual(afterSampleReplace.agentFaults, baseWithOnlyFault.agentFaults);

  // 7. Recuperación de cuenta (replaceStoredGuestState con guestStateFromHistory)
  const storage = memoryStorage();
  const locks = queuedLocks();
  storage.setItem(GUEST_STORAGE_KEY, serializeGuestState(afterSampleReplace));

  const accountSource = apply(
    createInitialGuestState(),
    [{ type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" }],
    day0,
  );
  const history = historyFromGuestState(accountSource);
  assert.ok(history);
  const recovered = guestStateFromHistory(history);
  assert.ok(recovered);
  assert.deepEqual(recovered.agentFaults, []);

  const replaced = await replaceStoredGuestState(storage, recovered, {
    locks,
    fence: null,
  });
  assert.equal(replaced.result.valid, true);
  assert.deepEqual(replaced.state.agentFaults, baseWithOnlyFault.agentFaults);
  assert.deepEqual(
    readGuestStoreMemory(storage).state.agentFaults,
    baseWithOnlyFault.agentFaults,
  );
});

test("en «sin pistas» no se muestra la explicación ni nada que revele la respuesta; abrir pistas cuenta como ayuda", () => {
  const initial = createInitialGuestState();
  const chosen = exampleChosen(initial);
  const grammarFault = chosen.find((item) => item.type === "gramatica")!;
  const pronFault = chosen.find((item) => item.type === "pronunciacion")!;

  // Sin pistas antes de enviar: no muestra explicación, ni mejor frase, ni palabras clave, ni FALTÓ
  const hiddenGrammar = getAgentPracticeVisibility(
    grammarFault,
    "sin-pistas",
    false,
  );
  assert.equal(hiddenGrammar.showReason, false);
  assert.equal(hiddenGrammar.showBetter, false);
  assert.equal(hiddenGrammar.showKeywords, false);
  assert.equal(hiddenGrammar.showMissed, false);
  assert.equal(hiddenGrammar.showSaid, true);

  // En pronunciación (DIJE === MEJOR), sin pistas tampoco revela la palabra ni la explicación fonética
  const hiddenPron = getAgentPracticeVisibility(pronFault, "sin-pistas", false);
  assert.equal(hiddenPron.showReason, false);
  assert.equal(hiddenPron.showBetter, false);
  assert.equal(hiddenPron.showKeywords, false);
  assert.equal(hiddenPron.showSaid, false);

  // Al abrir «palabras-clave» o «frase-completa», se muestra la explicación y cuenta como ayuda usada
  const withKeywords = getAgentPracticeVisibility(
    grammarFault,
    "palabras-clave",
    false,
  );
  assert.equal(withKeywords.showKeywords, true);
  assert.equal(withKeywords.showReason, true);
  assert.equal(withKeywords.showBetter, false);
  assert.equal(
    maxSupportLevel("sin-pistas", "palabras-clave"),
    "palabras-clave",
  );

  const withFull = getAgentPracticeVisibility(
    grammarFault,
    "frase-completa",
    false,
  );
  assert.equal(withFull.showBetter, true);
  assert.equal(withFull.showReason, true);
  assert.equal(
    maxSupportLevel("sin-pistas", "frase-completa"),
    "frase-completa",
  );

  // Tras enviar la respuesta, se muestra la referencia y la explicación para comparar
  const afterSubmit = getAgentPracticeVisibility(
    pronFault,
    "sin-pistas",
    true,
  );
  assert.equal(afterSubmit.showBetter, true);
  assert.equal(afterSubmit.showReason, true);

  // Comprueba que practice-view.tsx no muestre fault.reason sin pasar por visibilidad de apoyo
  const practiceViewSource = readFileSync(
    new URL("../src/components/agent/practice-view.tsx", import.meta.url),
    "utf8",
  );
  assert.match(practiceViewSource, /getAgentPracticeVisibility\(/);
  assert.match(practiceViewSource, /visibility\.showReason/);
});

test("en «sin pistas» oculta DIJE si contiene la corrección (muletillas, repetición, mayúsculas) y protege motivo, palabras clave y hecho faltante", () => {
  const better = "I added indexes to speed up queries.";
  const leakingSaidCases = [
    // Muletilla al final (secuencia contenida)
    "I added indexes to speed up queries, you know.",
    // Muletillas al inicio y en medio (solo palabras quitadas)
    "Well, I, um, basically added like indexes to, you know, speed up queries.",
    // Palabras repetidas
    "I added added indexes to speed up queries queries.",
    // Mayúsculas, guion y puntuación distinta
    "I ADDED, indexes! to SPEED-UP queries?",
  ];

  for (const said of leakingSaidCases) {
    const fault = {
      said,
      better,
      reason: "Quita las muletillas o repeticiones para sonar más directo.",
    };
    const noHints = getAgentPracticeVisibility(fault, "sin-pistas", false);
    assert.equal(noHints.showSaid, false, `sin-pistas debe ocultar: ${said}`);
    assert.equal(noHints.showReason, false, `sin-pistas oculta motivo: ${said}`);
    assert.equal(noHints.showBetter, false);
    assert.equal(noHints.showKeywords, false);

    // Con palabras clave tampoco debe enseñar un DIJE que contiene MEJOR entero
    const keywordsOnly = getAgentPracticeVisibility(
      fault,
      "palabras-clave",
      false,
    );
    assert.equal(
      keywordsOnly.showSaid,
      false,
      `palabras-clave debe ocultar DIJE revelador: ${said}`,
    );
    assert.equal(keywordsOnly.showKeywords, true);

    // Abrir frase completa (cuenta como ayuda completa) o enviar ya lo permite ver
    const full = getAgentPracticeVisibility(fault, "frase-completa", false);
    assert.equal(full.showBetter, true);
    assert.equal(full.showReason, true);

    const submitted = getAgentPracticeVisibility(fault, "sin-pistas", true);
    assert.equal(submitted.showBetter, true);
    assert.equal(submitted.showReason, true);
  }

  // Cuando DIJE sí cambia palabras y no contiene MEJOR, sigue mostrándose en «sin pistas»
  for (const [said, target] of [
    [
      "I migrate the payment service to a Node.js API.",
      "I migrated the payment service to a Node.js API.",
    ],
    ["I used C#.", "I used C++."],
  ] as const) {
    const vis = getAgentPracticeVisibility(
      { said, better: target },
      "sin-pistas",
      false,
    );
    assert.equal(vis.showSaid, true, `debe mostrar DIJE no revelador: ${said}`);
  }

  // Si motivo o FALTÓ contienen la corrección entera, tampoco se revelan con palabras clave
  const leakingMetaFault = {
    said: "I put indexes for slow queries.",
    better,
    reason: "Di «I added indexes to speed up queries» en lugar de «put».",
    missed: "I added indexes to speed up queries.",
  };
  const noHintsMeta = getAgentPracticeVisibility(
    leakingMetaFault,
    "sin-pistas",
    false,
  );
  assert.equal(noHintsMeta.showReason, false);
  assert.equal(noHintsMeta.showMissed, false);

  const keywordsMeta = getAgentPracticeVisibility(
    leakingMetaFault,
    "palabras-clave",
    false,
  );
  assert.equal(keywordsMeta.showReason, false);
  assert.equal(keywordsMeta.showMissed, false);

  const fullMeta = getAgentPracticeVisibility(
    leakingMetaFault,
    "frase-completa",
    false,
  );
  assert.equal(fullMeta.showReason, true);
  assert.equal(fullMeta.showMissed, true);

  // Palabras clave de una sola letra nunca revelan literalmente la respuesta
  assert.notEqual(extractFaultKeywords("a")[0]?.toLowerCase(), "a");
  assert.equal(extractFaultKeywords("a")[0], "1 letra");
});
