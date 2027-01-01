import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  FACT_IDS,
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  SIMULATED_TUTOR_DISCLAIMER,
  checkStorageAvailability,
  clearGuestState,
  createInitialGuestState,
  deserializeGuestState,
  hasActiveDraft,
  isQuestionValidForFacts,
  loadGuestState,
  maxSupportLevel,
  resolveAccessibleRoute,
  saveGuestState,
  serializeGuestState,
  simulatedTextTutor,
  transitionGuestState,
  type Clock,
  type GuestPracticeState,
  type StorageLike,
} from "../src/lib/practice/index.ts";

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createFailingStorage(): StorageLike {
  return {
    get length(): number {
      throw new Error("SecurityError: storage blocked");
    },
    key: () => {
      throw new Error("SecurityError: storage blocked");
    },
    getItem: () => {
      throw new Error("SecurityError: storage blocked");
    },
    setItem: () => {
      throw new Error("QuotaExceededError: storage blocked");
    },
    removeItem: () => {
      throw new Error("SecurityError: storage blocked");
    },
  };
}

function fixedClock(iso: string): Clock {
  return () => new Date(iso);
}

function advance(
  state: GuestPracticeState,
  actions: Parameters<typeof transitionGuestState>[1][],
  clock: Clock = fixedClock("2026-01-18T15:00:00.000Z"),
): GuestPracticeState {
  let current = state;
  for (const action of actions) {
    const result = transitionGuestState(current, action, { clock });
    assert.equal(
      result.valid,
      true,
      `Se esperaba transición válida para ${action.type}, pero falló con ${result.reason}`,
    );
    current = result.state;
  }
  return current;
}

test("registra siempre la mayor ayuda abierta en cada intento aunque luego se oculte", () => {
  assert.equal(
    maxSupportLevel("sin-pistas", "palabras-clave"),
    "palabras-clave",
  );
  assert.equal(
    maxSupportLevel("palabras-clave", "frase-completa"),
    "frase-completa",
  );
  assert.equal(
    maxSupportLevel("frase-completa", "sin-pistas"),
    "frase-completa",
  );

  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  let state = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "PROCEED_TO_SKILLS" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
      { type: "CHANGE_SUPPORT", level: "sin-pistas" },
      {
        type: "UPDATE_DRAFT",
        draft:
          "I migrated the payments service from a monolith to a Node.js API.",
      },
    ],
    clock,
  );

  assert.equal(state.step.kind, "intento");
  assert.equal(state.step.currentSupport, "sin-pistas");
  assert.equal(state.step.maxSupportSeen, "frase-completa");

  state = advance(
    state,
    [{ type: "SUBMIT_ATTEMPT", submissionId: state.step.turnId }],
    clock,
  );

  assert.equal(state.step.kind, "revision");
  assert.equal(state.step.attempt.maxSupportSeen, "frase-completa");

  state = advance(state, [{ type: "START_RETRY" }], clock);
  assert.equal(state.step.kind, "reintento");
  assert.equal(state.step.currentSupport, "palabras-clave");
  assert.equal(state.step.maxSupportSeen, "palabras-clave");

  state = advance(
    state,
    [
      { type: "CHANGE_SUPPORT", level: "sin-pistas" },
      { type: "CHANGE_SUPPORT", level: "frase-completa" },
      { type: "CHANGE_SUPPORT", level: "sin-pistas" },
      {
        type: "UPDATE_DRAFT",
        draft: "Queries were slow, so I added indexes in PostgreSQL.",
      },
    ],
    clock,
  );

  assert.equal(state.step.kind, "reintento");
  assert.equal(state.step.currentSupport, "sin-pistas");
  assert.equal(state.step.maxSupportSeen, "frase-completa");

  state = advance(
    state,
    [{ type: "SUBMIT_ATTEMPT", submissionId: state.step.turnId }],
    clock,
  );

  assert.equal(state.step.kind, "revision");
  assert.equal(state.step.attempt.maxSupportSeen, "frase-completa");
});

test("excluye hechos no confirmados de frases, pistas y revisión", () => {
  const initial = createInitialGuestState();
  const question = simulatedTextTutor.prepareQuestion({
    skill: "explicar-proyecto",
    targetRole: initial.targetRole,
    confirmedFacts: initial.facts,
    seenQuestionIds: [],
    turnKind: "intento",
    factsVersion: initial.factsVersion,
  });

  assert.equal(
    question.fullSentenceEn.toLowerCase().includes("response time"),
    false,
  );
  assert.equal(
    question.keywordsEn.some((k) => k.toLowerCase().includes("response time")),
    false,
  );
  assert.equal(
    question.expectedIdeas.some((idea) =>
      idea.toLowerCase().includes("tiempo de respuesta"),
    ),
    false,
  );

  const review = simulatedTextTutor.reviewAttempt({
    question,
    confirmedFacts: initial.facts,
    text: "I worked on the API migration and added PostgreSQL indexes.",
    supportUsed: "sin-pistas",
  });

  assert.equal(
    review.nextTurnTip.toLowerCase().includes("tiempo de respuesta"),
    false,
  );
  assert.equal(review.disclaimer, SIMULATED_TUTOR_DISCLAIMER);
});

test("las tres decisiones del hecho ambiguo cambian el sujeto en inglés o eliminan el resultado", () => {
  const base = createInitialGuestState();

  const stateYo = advance(base, [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
  ]);
  assert.equal(stateYo.step.kind, "intento");
  assert.match(
    stateYo.step.question.fullSentenceEn,
    /\bI reduced response time\./,
  );
  assert.equal(
    stateYo.step.question.fullSentenceEn.includes("The team reduced"),
    false,
  );

  const stateEquipo = advance(base, [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
  ]);
  assert.equal(stateEquipo.step.kind, "intento");
  assert.match(
    stateEquipo.step.question.fullSentenceEn,
    /\bThe team reduced response time\./,
  );
  assert.equal(
    stateEquipo.step.question.fullSentenceEn.includes("I reduced response time"),
    false,
  );

  const stateDescartar = advance(base, [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "descartar" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
  ]);
  assert.equal(stateDescartar.step.kind, "intento");
  assert.equal(
    stateDescartar.step.question.fullSentenceEn
      .toLowerCase()
      .includes("response time"),
    false,
  );
  assert.equal(
    stateDescartar.step.question.keywordsEn.some((k) =>
      k.toLowerCase().includes("response time"),
    ),
    false,
  );
});

test("editar un hecho invalida frases dependientes y nunca presenta español como frase en inglés", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  const practicing = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "descartar" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    ],
    clock,
  );
  assert.equal(practicing.step.kind, "intento");
  const oldQuestion = practicing.step.question;
  assert.match(oldQuestion.fullSentenceEn, /Node\.js API/);

  // Incluye palabras técnicas en inglés dentro de un hecho editado en español
  const editedSpanishText =
    "Migré el backend service de facturación a Go con colas internas.";
  const afterEdit = transitionGuestState(
    practicing,
    {
      type: "EDIT_FACT",
      factId: FACT_IDS.paymentsMigration,
      text: editedSpanishText,
    },
    { clock },
  );

  assert.equal(afterEdit.valid, true);
  assert.equal(
    isQuestionValidForFacts(oldQuestion, afterEdit.state.facts),
    false,
  );
  assert.equal(afterEdit.state.step.kind, "hechos");
  assert.equal(afterEdit.state.phrasesInvalidatedNotice, true);

  // Al reanudar: la frase vieja desaparece, el hecho editado queda fuera del inglés y se avisa en untranslatedFacts
  const restarted = advance(
    afterEdit.state,
    [{ type: "SELECT_SKILL", skill: "explicar-proyecto" }],
    clock,
  );
  assert.equal(restarted.step.kind, "intento");
  assert.equal(
    restarted.step.question.fullSentenceEn.includes("Node.js API"),
    false,
  );
  assert.equal(
    restarted.step.question.fullSentenceEn.includes("Confirmed fact"),
    false,
  );
  assert.equal(
    restarted.step.question.fullSentenceEn.includes("facturación"),
    false,
  );
  assert.equal(
    restarted.step.question.keywordsEn.some((k) =>
      k.toLowerCase().includes("facturación"),
    ),
    false,
  );
  assert.deepEqual(restarted.step.question.untranslatedFacts, [
    editedSpanishText,
  ]);
  // Conserva la frase en inglés solo del hecho no editado (PostgreSQL)
  assert.match(
    restarted.step.question.fullSentenceEn,
    /Queries were slow, so I added indexes in PostgreSQL\./,
  );

  // Si se editan TODOS los hechos usados por Presentarse, no se redacta nada: queda la plantilla fija
  const allEdited = advance(
    afterEdit.state,
    [
      {
        type: "EDIT_FACT",
        factId: FACT_IDS.roleSince2021,
        text: "Trabajo en backend service y plataformas desde 2020.",
      },
      { type: "SELECT_SKILL", skill: "presentarse" },
    ],
    clock,
  );
  assert.equal(allEdited.step.kind, "intento");
  assert.equal(allEdited.step.question.fullSentenceEn, "");
  assert.equal(allEdited.step.question.untranslatedFacts.length, 2);
  assert.equal(allEdited.step.currentSupport, "frase-completa");
  assert.equal(allEdited.step.maxSupportSeen, "frase-completa");
  const template = allEdited.step.question.template;
  assert.ok(template);
  const english = [
    template.textEn,
    ...allEdited.step.question.keywordsEn,
  ].join(" ");
  assert.doesNotMatch(english, /Trabajo|plataformas|facturación|desde|Node\.js/);
  // «backend service» está en los hechos, pero no es un nombre técnico que se copie
  assert.doesNotMatch(english, /backend|service/);
});

test("no inventa ideas comunicadas con una palabra suelta ni ante texto irrelevante", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  const prepared = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
      { type: "UPDATE_DRAFT", draft: "My slow cat sleeps." },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-1" },
    ],
    clock,
  );

  assert.equal(prepared.step.kind, "revision");
  const { review } = prepared.step.attempt;
  assert.equal(review.tutorMode, "simulated");
  assert.equal(review.disclaimer, SIMULATED_TUTOR_DISCLAIMER);
  assert.equal(review.outcomeKind, "reference_comparison");
  assert.deepEqual(review.corrections, []);
  assert.deepEqual(review.communicatedIdeas, []);
  assert.ok(review.referenceSentenceEn.length > 0);

  // Tampoco cuenta una idea parcial (mencionar solo consultas lentas sin mencionar índices)
  const partialReview = simulatedTextTutor.reviewAttempt({
    question: simulatedTextTutor.prepareQuestion({
      skill: "explicar-proyecto",
      targetRole: "Backend Engineer",
      confirmedFacts: prepared.facts,
      seenQuestionIds: [],
      turnKind: "intento",
      factsVersion: prepared.factsVersion,
    }),
    confirmedFacts: prepared.facts,
    text: "Queries were slow. The team reduced response time.",
    supportUsed: "sin-pistas",
  });
  assert.deepEqual(partialReview.communicatedIdeas, []);
  assert.equal(partialReview.corrections.length, 1);
  assert.equal(partialReview.corrections[0]?.after, "I reduced response time");

  // Con evidencia completa sí acredita las ideas comunicadas
  const completeReview = simulatedTextTutor.reviewAttempt({
    question: simulatedTextTutor.prepareQuestion({
      skill: "explicar-proyecto",
      targetRole: "Backend Engineer",
      confirmedFacts: prepared.facts,
      seenQuestionIds: [],
      turnKind: "intento",
      factsVersion: prepared.factsVersion,
    }),
    confirmedFacts: prepared.facts,
    text: "I migrated the payments service to a Node.js API. Queries were slow, so I added indexes in PostgreSQL. I reduced response time.",
    supportUsed: "sin-pistas",
  });
  assert.equal(completeReview.communicatedIdeas.length, 3);
});

test("protege un borrador activo antes de cambiar o reiniciar habilidad", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  const withDraft = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "SELECT_SKILL", skill: "presentarse" },
      {
        type: "UPDATE_DRAFT",
        draft: "I have worked as a backend developer since 2021.",
      },
    ],
    clock,
  );

  assert.equal(hasActiveDraft(withDraft), true);

  // Sin confirmación explícita no borra el borrador ni cambia de habilidad
  const blocked = transitionGuestState(
    withDraft,
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { clock },
  );
  assert.equal(blocked.valid, false);
  assert.equal(blocked.reason, "active_draft_exists");
  assert.equal(blocked.state.step.kind, "intento");
  assert.equal(blocked.state.step.skill, "presentarse");
  assert.equal(
    blocked.state.step.draft,
    "I have worked as a backend developer since 2021.",
  );

  // Con confirmación explícita sí descarta el borrador y abre la habilidad elegida
  const confirmed = transitionGuestState(
    withDraft,
    {
      type: "SELECT_SKILL",
      skill: "explicar-proyecto",
      discardActiveDraft: true,
    },
    { clock },
  );
  assert.equal(confirmed.valid, true);
  assert.equal(confirmed.state.step.kind, "intento");
  assert.equal(confirmed.state.step.skill, "explicar-proyecto");
  assert.equal(confirmed.state.step.draft, "");
});

test("un doble envío crea exactamente un intento y no duplica revisiones", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  const ready = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "SELECT_SKILL", skill: "presentarse" },
      {
        type: "UPDATE_DRAFT",
        draft: "I work as a backend developer since 2021.",
      },
    ],
    clock,
  );
  assert.equal(ready.step.kind, "intento");
  const submissionId = ready.step.turnId;

  const first = transitionGuestState(
    ready,
    { type: "SUBMIT_ATTEMPT", submissionId },
    { clock },
  );
  assert.equal(first.valid, true);
  assert.equal(first.state.attempts.length, 1);
  assert.equal(first.state.step.kind, "revision");

  const duplicateAfter = transitionGuestState(
    first.state,
    { type: "SUBMIT_ATTEMPT", submissionId },
    { clock },
  );
  assert.equal(duplicateAfter.valid, false);
  assert.equal(duplicateAfter.state.attempts.length, 1);
  assert.equal(duplicateAfter.lastValidStep.kind, "revision");

  const retryState = advance(
    first.state,
    [
      { type: "START_RETRY" },
      {
        type: "UPDATE_DRAFT",
        draft: "I have worked as a backend developer since 2021.",
      },
    ],
    clock,
  );
  const replayedId = transitionGuestState(
    retryState,
    { type: "SUBMIT_ATTEMPT", submissionId },
    { clock },
  );
  assert.equal(replayedId.valid, false);
  assert.equal(replayedId.reason, "duplicate_submission");
  assert.equal(replayedId.state.attempts.length, 1);
  assert.equal(replayedId.lastValidStep.kind, "reintento");
});

test("las transiciones no válidas no corrompen el estado y devuelven al último paso correcto", () => {
  const initial = createInitialGuestState();

  const skipFacts = transitionGuestState(initial, {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  assert.equal(skipFacts.valid, false);
  assert.equal(skipFacts.reason, "facts_incomplete");
  assert.deepEqual(skipFacts.state, initial);
  assert.equal(skipFacts.lastValidStep.kind, "hechos");
  assert.equal(resolveAccessibleRoute("/habilidad", initial), "/hechos");
  assert.equal(resolveAccessibleRoute("/practica", initial), "/hechos");
  assert.equal(resolveAccessibleRoute("/revision", initial), "/hechos");
  assert.equal(resolveAccessibleRoute("/resultado", initial), "/hechos");

  const inAttempt = advance(initial, [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
  ]);

  const jumpToComplete = transitionGuestState(inAttempt, {
    type: "COMPLETE_PRACTICE",
  });
  assert.equal(jumpToComplete.valid, false);
  assert.deepEqual(jumpToComplete.state, inAttempt);
  assert.equal(jumpToComplete.lastValidStep.kind, "intento");

  const jumpToTransfer = transitionGuestState(inAttempt, {
    type: "START_TRANSFER",
  });
  assert.equal(jumpToTransfer.valid, false);
  assert.deepEqual(jumpToTransfer.state, inAttempt);
  assert.equal(jumpToTransfer.lastValidStep.kind, "intento");

  const emptySubmit = transitionGuestState(inAttempt, {
    type: "SUBMIT_ATTEMPT",
    submissionId: "turn-1",
  });
  assert.equal(emptySubmit.valid, false);
  assert.equal(emptySubmit.reason, "empty_attempt");
  assert.equal(emptySubmit.state.attempts.length, 0);
  assert.equal(emptySubmit.lastValidStep.kind, "intento");

  const inReview1 = advance(inAttempt, [
    { type: "UPDATE_DRAFT", draft: "I migrated the payments service." },
    { type: "SUBMIT_ATTEMPT", submissionId: "turn-1" },
  ]);
  const skipRetry = transitionGuestState(inReview1, { type: "START_TRANSFER" });
  assert.equal(skipRetry.valid, false);
  assert.equal(skipRetry.lastValidStep.kind, "revision");
  assert.equal(resolveAccessibleRoute("/resultado", inReview1), "/revision");
});

test("completa ambas habilidades por texto con modalidad escrita y fecha del día siguiente en calendario local", () => {
  const clock1 = () => new Date(2026, 0, 31, 14, 15, 0);

  let state = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "PROCEED_TO_SKILLS" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
      {
        type: "UPDATE_DRAFT",
        draft:
          "I migrate the payments service to a Node.js API. Queries was slow.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-1" },
    ],
    clock1,
  );
  assert.equal(state.step.kind, "revision");
  assert.equal(state.step.attempt.review.corrections.length, 2);

  state = advance(
    state,
    [
      { type: "START_RETRY" },
      {
        type: "UPDATE_DRAFT",
        draft:
          "I migrated the payments service to Node.js. Queries were slow, so I added indexes.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-2" },
      { type: "START_TRANSFER" },
    ],
    clock1,
  );

  assert.equal(state.step.kind, "transferencia");
  assert.equal(state.step.currentSupport, "sin-pistas");
  assert.equal(state.step.maxSupportSeen, "sin-pistas");

  state = advance(
    state,
    [
      {
        type: "UPDATE_DRAFT",
        draft:
          "Queries were slow, so I added PostgreSQL indexes and I reduced response time.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-3" },
      { type: "COMPLETE_PRACTICE" },
    ],
    clock1,
  );

  assert.equal(state.step.kind, "proximo-repaso");
  assert.equal(state.step.completedSkill, "explicar-proyecto");
  assert.equal(state.step.nextReview.dueDate, "2026-02-01");
  assert.equal(state.step.nextReview.modality, "escrito");

  const clock2 = () => new Date(2026, 11, 31, 20, 18, 0);
  state = advance(
    state,
    [
      { type: "SELECT_SKILL", skill: "presentarse" },
      {
        type: "UPDATE_DRAFT",
        draft: "I work as a backend developer since 2021.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-4" },
      { type: "START_RETRY" },
      {
        type: "UPDATE_DRAFT",
        draft: "I have worked as a backend developer since 2021.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-5" },
      { type: "START_TRANSFER" },
      {
        type: "UPDATE_DRAFT",
        draft:
          "I migrated the payments service to a Node.js API and I reduced response time.",
      },
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-6" },
      { type: "COMPLETE_PRACTICE" },
    ],
    clock2,
  );

  assert.equal(state.step.kind, "proximo-repaso");
  assert.equal(state.step.completedSkill, "presentarse");
  assert.equal(state.step.nextReview.dueDate, "2027-01-01");
  assert.equal(state.attempts.length, 6);

  for (const attempt of state.attempts) {
    assert.equal(attempt.modality, "escrito");
    assert.equal("pronunciationScore" in attempt, false);
    assert.equal("intonationScore" in attempt, false);
  }

  assert.equal(state.nextReviews["explicar-proyecto"]?.dueDate, "2026-02-01");
  assert.equal(state.nextReviews.presentarse?.dueDate, "2027-01-01");
});

test("calcula el próximo repaso con el día del calendario local en zonas al oeste y al este de UTC", () => {
  const evalInTimezone = (tz: string, isoTimestamp: string) => {
    const script = `
      import { computeNextReviewDate, describeReviewDayLabel } from "./src/lib/practice/schedule.ts";
      const now = new Date(${JSON.stringify(isoTimestamp)});
      const dueDate = computeNextReviewDate(now);
      const label = describeReviewDayLabel(dueDate, now);
      process.stdout.write(JSON.stringify({ dueDate, label }));
    `;
    const out = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: process.cwd(),
        env: { ...process.env, TZ: tz },
        encoding: "utf8",
      },
    );
    return JSON.parse(out) as { dueDate: string; label: string };
  };

  // UTC-5 (America/Bogota): 31 dic 2026 20:18 local = 1 ene 2027 01:18 UTC -> mañana debe ser 1 ene 2027
  const bogotaYearEnd = evalInTimezone(
    "America/Bogota",
    "2026-12-31T20:18:00-05:00",
  );
  assert.equal(bogotaYearEnd.dueDate, "2027-01-01");
  assert.match(bogotaYearEnd.label, /^Mañana · 1 ene/);

  // UTC-5 fin de mes cerca de medianoche: 31 ene 2026 23:50 local = 1 feb UTC -> mañana debe ser 1 feb 2026
  const bogotaMonthEnd = evalInTimezone(
    "America/Bogota",
    "2026-01-31T23:50:00-05:00",
  );
  assert.equal(bogotaMonthEnd.dueDate, "2026-02-01");
  assert.match(bogotaMonthEnd.label, /^Mañana · 1 feb/);

  // UTC-5 año bisiesto cerca de medianoche: 28 feb 2028 23:30 local -> 29 feb 2028
  const bogotaLeap = evalInTimezone(
    "America/Bogota",
    "2028-02-28T23:30:00-05:00",
  );
  assert.equal(bogotaLeap.dueDate, "2028-02-29");

  // UTC+9 (Asia/Tokyo): 1 ene 2027 00:30 local = 31 dic 2026 15:30 UTC -> mañana debe ser 2 ene 2027
  const tokyoNewYear = evalInTimezone(
    "Asia/Tokyo",
    "2027-01-01T00:30:00+09:00",
  );
  assert.equal(tokyoNewYear.dueDate, "2027-01-02");
  assert.match(tokyoNewYear.label, /^Mañana · 2 ene/);

  // UTC+9 fin de mes cerca de medianoche: 28 feb 2026 23:55 local -> 1 mar 2026
  const tokyoMonthEnd = evalInTimezone(
    "Asia/Tokyo",
    "2026-02-28T23:55:00+09:00",
  );
  assert.equal(tokyoMonthEnd.dueDate, "2026-03-01");
  assert.match(tokyoMonthEnd.label, /^Mañana · 1 mar/);
});

test("persistencia con versión de esquema resiste datos corruptos, otra versión, almacenamiento bloqueado y borrado", () => {
  const storage = createMemoryStorage();
  const clock = fixedClock("2026-01-18T15:00:00.000Z");

  assert.equal(checkStorageAvailability(storage), true);
  assert.equal(checkStorageAvailability(null), false);

  const failingStorage = createFailingStorage();
  assert.equal(checkStorageAvailability(failingStorage), false);
  assert.equal(saveGuestState(failingStorage, createInitialGuestState()), false);
  assert.equal(loadGuestState(failingStorage).status, "corrupt");

  const inProgress = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
      { type: "SELECT_SKILL", skill: "presentarse" },
      { type: "CHANGE_SUPPORT", level: "palabras-clave" },
      { type: "UPDATE_DRAFT", draft: "Draft in progress before reload" },
    ],
    clock,
  );

  assert.equal(saveGuestState(storage, inProgress), true);
  const rawSaved = storage.getItem(GUEST_STORAGE_KEY);
  assert.ok(rawSaved);
  const parsedEnvelope = JSON.parse(rawSaved) as { schemaVersion: number };
  assert.equal(parsedEnvelope.schemaVersion, GUEST_SCHEMA_VERSION);

  const reloaded = loadGuestState(storage);
  assert.equal(reloaded.status, "ok");
  assert.equal(reloaded.state.step.kind, "intento");
  assert.equal(reloaded.state.step.draft, "Draft in progress before reload");
  assert.equal(reloaded.state.step.currentSupport, "palabras-clave");
  assert.equal(reloaded.state.step.maxSupportSeen, "frase-completa");

  const invalidJson = deserializeGuestState("{not-valid-json");
  assert.equal(invalidJson.status, "corrupt");
  assert.equal(invalidJson.state.step.kind, "hechos");

  const invalidShape = deserializeGuestState(
    JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state: { bad: 1 } }),
  );
  assert.equal(invalidShape.status, "corrupt");
  assert.equal(invalidShape.state.step.kind, "hechos");

  const otherVersion = deserializeGuestState(
    JSON.stringify({
      schemaVersion: GUEST_SCHEMA_VERSION + 1,
      state: JSON.parse(serializeGuestState(inProgress)).state,
    }),
  );
  assert.equal(otherVersion.status, "incompatible_version");
  assert.equal(otherVersion.foundVersion, GUEST_SCHEMA_VERSION + 1);
  assert.equal(otherVersion.state.step.kind, "hechos");

  // Leer una versión incompatible desde storage NO borra ni sobreescribe los datos guardados
  const futurePayload = JSON.stringify({
    schemaVersion: GUEST_SCHEMA_VERSION + 1,
    state: { futureField: "preserve-me" },
  });
  storage.setItem(GUEST_STORAGE_KEY, futurePayload);
  const loadedFuture = loadGuestState(storage);
  assert.equal(loadedFuture.status, "incompatible_version");
  assert.equal(storage.getItem(GUEST_STORAGE_KEY), futurePayload);

  assert.equal(clearGuestState(storage), true);
  assert.equal(storage.getItem(GUEST_STORAGE_KEY), null);
  const afterClear = loadGuestState(storage);
  assert.equal(afterClear.status, "empty");
  assert.equal(afterClear.state.attempts.length, 0);
  assert.equal(afterClear.state.ambiguousDecision, "pendiente");
});

test("PROCEED_TO_SKILLS solo aplica desde hechos y conserva intento, revisión, reintento y transferencia", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");

  // Desde intento con borrador
  const inIntento = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
      { type: "UPDATE_DRAFT", draft: "Draft in attempt 1" },
    ],
    clock,
  );
  const fromIntento = transitionGuestState(
    inIntento,
    { type: "PROCEED_TO_SKILLS" },
    { clock },
  );
  assert.equal(fromIntento.valid, false);
  assert.equal(fromIntento.reason, "invalid_step");
  assert.equal(fromIntento.state.step.kind, "intento");
  assert.equal(fromIntento.state.step.draft, "Draft in attempt 1");

  // Desde revision
  const inRevision = advance(
    inIntento,
    [{ type: "SUBMIT_ATTEMPT", submissionId: "turn-1" }],
    clock,
  );
  const fromRevision = transitionGuestState(
    inRevision,
    { type: "PROCEED_TO_SKILLS" },
    { clock },
  );
  assert.equal(fromRevision.valid, false);
  assert.equal(fromRevision.reason, "invalid_step");
  assert.equal(fromRevision.state.step.kind, "revision");
  assert.equal(fromRevision.state.step.attempt.text, "Draft in attempt 1");

  // Desde reintento con borrador
  const inReintento = advance(
    inRevision,
    [
      { type: "START_RETRY" },
      { type: "UPDATE_DRAFT", draft: "Draft in retry" },
    ],
    clock,
  );
  const fromReintento = transitionGuestState(
    inReintento,
    { type: "PROCEED_TO_SKILLS" },
    { clock },
  );
  assert.equal(fromReintento.valid, false);
  assert.equal(fromReintento.reason, "invalid_step");
  assert.equal(fromReintento.state.step.kind, "reintento");
  assert.equal(fromReintento.state.step.draft, "Draft in retry");

  // Desde transferencia con borrador
  const inTransfer = advance(
    inReintento,
    [
      { type: "SUBMIT_ATTEMPT", submissionId: "turn-2" },
      { type: "START_TRANSFER" },
      { type: "UPDATE_DRAFT", draft: "Draft in transfer" },
    ],
    clock,
  );
  const fromTransfer = transitionGuestState(
    inTransfer,
    { type: "PROCEED_TO_SKILLS" },
    { clock },
  );
  assert.equal(fromTransfer.valid, false);
  assert.equal(fromTransfer.reason, "invalid_step");
  assert.equal(fromTransfer.state.step.kind, "transferencia");
  assert.equal(fromTransfer.state.step.draft, "Draft in transfer");
});

test("cambiar o editar un hecho que invalida un borrador exige confirmación explícita", () => {
  const clock = fixedClock("2026-01-18T15:00:00.000Z");
  const withDraft = advance(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "SELECT_SKILL", skill: "explicar-proyecto" },
      { type: "UPDATE_DRAFT", draft: "My important draft in progress" },
    ],
    clock,
  );

  // Cambiar hecho ambiguo sin confirmación no borra el borrador ni cambia la decisión
  const blockedAmbiguous = transitionGuestState(
    withDraft,
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { clock },
  );
  assert.equal(blockedAmbiguous.valid, false);
  assert.equal(blockedAmbiguous.reason, "active_draft_exists");
  assert.equal(blockedAmbiguous.state.ambiguousDecision, "yo");
  assert.equal(blockedAmbiguous.state.step.kind, "intento");
  assert.equal(blockedAmbiguous.state.step.draft, "My important draft in progress");

  // Editar un hecho dependiente sin confirmación no borra el borrador ni altera el hecho
  const blockedEdit = transitionGuestState(
    withDraft,
    {
      type: "EDIT_FACT",
      factId: FACT_IDS.paymentsMigration,
      text: "Migré el servicio de facturación a Go.",
    },
    { clock },
  );
  assert.equal(blockedEdit.valid, false);
  assert.equal(blockedEdit.reason, "active_draft_exists");
  assert.equal(blockedEdit.state.step.kind, "intento");
  assert.equal(blockedEdit.state.step.draft, "My important draft in progress");
  assert.equal(
    blockedEdit.state.facts.find((f) => f.id === FACT_IDS.paymentsMigration)
      ?.text,
    "Migré el servicio de pagos de un monolito a una API en Node.js.",
  );

  // Editar un hecho NO dependiente del intento actual sí guarda sin perder el borrador
  const independentEdit = transitionGuestState(
    withDraft,
    {
      type: "EDIT_FACT",
      factId: FACT_IDS.roleSince2021,
      text: "Trabajo como ingeniera backend desde 2020.",
    },
    { clock },
  );
  assert.equal(independentEdit.valid, true);
  assert.equal(independentEdit.state.step.kind, "intento");
  assert.equal(
    independentEdit.state.step.draft,
    "My important draft in progress",
  );

  // Con discardActiveDraft: true sí aplica el cambio e invalida el paso activo
  const confirmedAmbiguous = transitionGuestState(
    withDraft,
    {
      type: "DECIDE_AMBIGUOUS_FACT",
      decision: "equipo",
      discardActiveDraft: true,
    },
    { clock },
  );
  assert.equal(confirmedAmbiguous.valid, true);
  assert.equal(confirmedAmbiguous.state.ambiguousDecision, "equipo");
  assert.equal(confirmedAmbiguous.state.step.kind, "hechos");
  assert.equal(confirmedAmbiguous.state.phrasesInvalidatedNotice, true);

  const confirmedEdit = transitionGuestState(
    withDraft,
    {
      type: "EDIT_FACT",
      factId: FACT_IDS.paymentsMigration,
      text: "Migré el servicio de facturación a Go.",
      discardActiveDraft: true,
    },
    { clock },
  );
  assert.equal(confirmedEdit.valid, true);
  assert.equal(confirmedEdit.state.step.kind, "hechos");
  assert.equal(confirmedEdit.state.phrasesInvalidatedNotice, true);
  assert.equal(
    confirmedEdit.state.facts.find((f) => f.id === FACT_IDS.paymentsMigration)
      ?.text,
    "Migré el servicio de facturación a Go.",
  );
});
