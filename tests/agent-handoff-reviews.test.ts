import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AGENT_FAULT_TYPE_LABEL,
  EXAMPLE_SUMMARY,
  MAX_SAVED_AGENT_FAULTS,
  buildAgentContext,
  compareAgentFaultAnswer,
  extractFaultKeywords,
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
  openGuestStore,
  readGuestStoreMemory,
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
  assert.equal(hasUserWorkToLose(outcome.state), true);
  assert.equal(hasWorkToLoseOnReplaceCv(outcome.state), true);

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
