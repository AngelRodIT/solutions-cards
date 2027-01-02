import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  guestStateFromHistory,
  historyFromGuestState,
  parseHistory,
} from "../src/lib/account/history.ts";
import {
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  applyReviewAttempt,
  createInitialGuestState,
  describeReviewProgressionReason,
  deserializeGuestState,
  evaluateScheduledReview,
  executeAtomicGuestTransition,
  hasAttemptModifiedReview,
  listEvaluatedReviews,
  openGuestStore,
  readGuestStoreMemory,
  replaceStoredGuestState,
  resolveReviewIntervalDays,
  serializeGuestState,
  simulatedTextTutor,
  summarizeWrittenProgress,
  transitionGuestState,
  type Clock,
  type GuestAction,
  type GuestPracticeState,
  type StorageLike,
  type TextTutor,
  type WebLocksLike,
} from "../src/lib/practice/index.ts";
import type { SkillSlug, SupportLevelId } from "../src/lib/skills.ts";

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
  tutor: TextTutor = simulatedTextTutor,
): GuestPracticeState {
  return actions.reduce((current, action) => {
    const result = transitionGuestState(current, action, { clock, tutor });
    assert.equal(result.valid, true, `${action.type}: ${result.reason}`);
    return result.state;
  }, state);
}

function readyBase(clock: Clock): GuestPracticeState {
  return apply(
    createInitialGuestState(),
    [
      { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
      { type: "PROCEED_TO_SKILLS" },
    ],
    clock,
  );
}

function completeCycle(
  state: GuestPracticeState,
  skill: SkillSlug,
  clock: Clock,
  options: {
    readonly transferSupport?: SupportLevelId;
    readonly hideSupportAfterOpening?: boolean;
    readonly transferDraft?: string;
    readonly stopBeforeComplete?: boolean;
  } = {},
): GuestPracticeState {
  let current = apply(state, [{ type: "SELECT_SKILL", skill }], clock);

  const submitCurrent = (draft: string, openSupport?: SupportLevelId) => {
    assert.ok("turnId" in current.step);
    const { turnId } = current.step;
    const steps: GuestAction[] = [];
    if (openSupport !== undefined) {
      steps.push({ type: "CHANGE_SUPPORT", level: openSupport, turnId });
      if (options.hideSupportAfterOpening) {
        steps.push({ type: "CHANGE_SUPPORT", level: "sin-pistas", turnId });
      }
    }
    steps.push(
      { type: "UPDATE_DRAFT", draft, turnId },
      { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
    );
    current = apply(current, steps, clock);
  };

  submitCurrent("I have worked as a backend developer since 2021.");
  current = apply(current, [{ type: "START_RETRY" }], clock);
  submitCurrent(
    "I migrated the payments service from a monolith to a Node.js API.",
  );
  current = apply(current, [{ type: "START_TRANSFER" }], clock);
  submitCurrent(
    options.transferDraft ??
      "Queries were slow, so I added indexes in PostgreSQL and I reduced response time.",
    options.transferSupport,
  );

  if (options.stopBeforeComplete) {
    return current;
  }
  return apply(current, [{ type: "COMPLETE_PRACTICE" }], clock);
}

test("intervalos de 1, 3 y 7 días: avanza sin pistas en otro día, mantiene en mismo día o palabras clave y vuelve a 1 con frase completa", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  let state = readyBase(day0);

  // Día 0 (18 ene): primer ciclo -> 1 día (due 19 ene), apoyo sugerido palabras clave
  state = completeCycle(state, "explicar-proyecto", day0);
  const r1 = state.nextReviews["explicar-proyecto"]!;
  assert.equal(r1.intervalDays, 1);
  assert.equal(r1.dueDate, "2026-01-19");
  assert.equal(r1.progression, "initial");
  assert.equal(r1.recommendedSupport, "palabras-clave");
  assert.equal(r1.modality, "escrito");

  // Repetir el MISMO día (18 ene) sin pistas -> se mantiene en 1 día
  const day0Later = localClock(2026, 1, 18, 18, 0);
  state = completeCycle(state, "explicar-proyecto", day0Later);
  const rSameDay = state.nextReviews["explicar-proyecto"]!;
  assert.equal(rSameDay.intervalDays, 1);
  assert.equal(rSameDay.dueDate, "2026-01-19");
  assert.equal(rSameDay.progression, "maintained_same_day");

  // Día 1 (19 ene): al seleccionar la habilidad inicia con el apoyo recomendado (palabras clave)
  const day1 = localClock(2026, 1, 19, 9, 0);
  const startedDay1 = apply(
    state,
    [{ type: "SELECT_SKILL", skill: "explicar-proyecto" }],
    day1,
  );
  assert.equal(startedDay1.step.kind, "intento");
  assert.equal(startedDay1.step.currentSupport, "palabras-clave");

  // Completa el ciclo en día distinto (19 ene) sin pistas en la pregunta nueva -> avanza 1 -> 3 días (due 22 ene)
  state = completeCycle(state, "explicar-proyecto", day1);
  const r3 = state.nextReviews["explicar-proyecto"]!;
  assert.equal(r3.intervalDays, 3);
  assert.equal(r3.dueDate, "2026-01-22");
  assert.equal(r3.progression, "advanced");
  assert.equal(r3.recommendedSupport, "sin-pistas");

  // Día 4 (22 ene): abre palabras clave en la pregunta nueva -> se mantiene en 3 días (sin penalizar)
  const day4 = localClock(2026, 1, 22, 11, 0);
  state = completeCycle(state, "explicar-proyecto", day4, {
    transferSupport: "palabras-clave",
  });
  const r3Kept = state.nextReviews["explicar-proyecto"]!;
  assert.equal(r3Kept.intervalDays, 3);
  assert.equal(r3Kept.dueDate, "2026-01-25");
  assert.equal(r3Kept.progression, "maintained_keywords");

  // Día 7 (25 ene): responde sin pistas en día distinto -> avanza 3 -> 7 días (due 1 feb)
  const day7 = localClock(2026, 1, 25, 11, 0);
  state = completeCycle(state, "explicar-proyecto", day7);
  const r7 = state.nextReviews["explicar-proyecto"]!;
  assert.equal(r7.intervalDays, 7);
  assert.equal(r7.dueDate, "2026-02-01");
  assert.equal(r7.progression, "advanced");
  assert.equal(r7.recommendedSupport, "sin-pistas");

  // Día 14 (1 feb): responde sin pistas en otro día -> se mantiene en el tope de 7 días (due 8 feb)
  const day14 = localClock(2026, 2, 1, 11, 0);
  state = completeCycle(state, "explicar-proyecto", day14);
  const r7Max = state.nextReviews["explicar-proyecto"]!;
  assert.equal(r7Max.intervalDays, 7);
  assert.equal(r7Max.dueDate, "2026-02-08");
  assert.equal(r7Max.progression, "maintained_max");

  // Día 15 (2 feb): abre frase completa (aunque luego la oculte) -> vuelve a 1 día (due 3 feb)
  const day15 = localClock(2026, 2, 2, 11, 0);
  state = completeCycle(state, "explicar-proyecto", day15, {
    transferSupport: "frase-completa",
    hideSupportAfterOpening: true,
  });
  const rReset = state.nextReviews["explicar-proyecto"]!;
  assert.equal(rReset.intervalDays, 1);
  assert.equal(rReset.dueDate, "2026-02-03");
  assert.equal(rReset.progression, "reset_full_sentence");
  assert.equal(rReset.recommendedSupport, "palabras-clave");

  // La otra habilidad (presentarse) es independiente y empieza en 1 día
  state = completeCycle(state, "presentarse", day15);
  assert.equal(state.nextReviews.presentarse?.intervalDays, 1);
  assert.equal(state.nextReviews.presentarse?.dueDate, "2026-02-03");
});

test("calcula vencimiento al abrir la sesión sin tareas programadas y respeta zonas horarias para 1, 3 y 7 días", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  let state = readyBase(day0);
  state = completeCycle(state, "explicar-proyecto", day0);
  state = completeCycle(
    state,
    "explicar-proyecto",
    localClock(2026, 1, 19, 10, 0),
  ); // interval 3, due 2026-01-22
  state = completeCycle(state, "presentarse", localClock(2026, 1, 19, 11, 0)); // interval 1, due 2026-01-20

  // Al abrir el 19 ene: presentarse toca mañana, proyecto falta 3 días (ordenados por fecha)
  const on19 = listEvaluatedReviews(
    state.nextReviews,
    new Date(2026, 0, 19, 15, 0),
  );
  assert.deepEqual(
    on19.map((item) => [
      item.review.skill,
      item.dueState,
      item.intervalDays,
      item.daysUntilDue,
    ]),
    [
      ["presentarse", "due_tomorrow", 1, 1],
      ["explicar-proyecto", "upcoming", 3, 3],
    ],
  );
  assert.match(on19[1]!.dayLabel, /Día 3/);

  // Al abrir el 22 ene: presentarse venció hace 2 días y proyecto toca hoy
  const on22 = listEvaluatedReviews(
    state.nextReviews,
    new Date(2026, 0, 22, 9, 0),
  );
  assert.equal(on22[0]!.review.skill, "presentarse");
  assert.equal(on22[0]!.dueState, "overdue");
  assert.equal(on22[0]!.daysUntilDue, -2);
  assert.match(on22[0]!.statusSummaryEs, /Vencido hace 2 días/);

  assert.equal(on22[1]!.review.skill, "explicar-proyecto");
  assert.equal(on22[1]!.dueState, "due_today");
  assert.equal(on22[1]!.daysUntilDue, 0);
  assert.match(on22[1]!.dayLabel, /^Hoy ·/);

  // Un reloj atrasado nunca avanza el intervalo
  const backInTime = localClock(2026, 1, 17, 10, 0);
  const backwards = completeCycle(state, "presentarse", backInTime);
  assert.equal(backwards.nextReviews.presentarse?.intervalDays, 1);
  assert.equal(
    backwards.nextReviews.presentarse?.progression,
    "maintained_same_day",
  );

  // Verificación explícita de zonas horarias oeste/este con 3 y 7 días
  const evalTz = (tz: string, iso: string, interval: 1 | 3 | 7) => {
    const script = `
      import { computeNextReviewDate } from "./src/lib/practice/schedule.ts";
      process.stdout.write(computeNextReviewDate(new Date(${JSON.stringify(iso)}), ${interval}));
    `;
    return execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: process.cwd(),
      env: { ...process.env, TZ: tz },
      encoding: "utf8",
    });
  };
  assert.equal(
    evalTz("America/Bogota", "2026-12-31T21:00:00-05:00", 3),
    "2027-01-03",
  );
  assert.equal(
    evalTz("America/Bogota", "2026-12-31T21:00:00-05:00", 7),
    "2027-01-07",
  );
  assert.equal(
    evalTz("Asia/Tokyo", "2027-01-01T01:00:00+09:00", 3),
    "2027-01-04",
  );
  assert.equal(
    evalTz("Asia/Tokyo", "2027-01-01T01:00:00+09:00", 7),
    "2027-01-08",
  );
});

test("cada intento modifica un repaso una sola vez: directo, al recargar, con dos pestañas y al recuperar de la cuenta", async () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  let state = completeCycle(readyBase(day0), "presentarse", day0);

  // 1) Reaplicar el mismo intento directamente es idempotente
  const firstReview = state.nextReviews.presentarse!;
  const lastAttempt = state.attempts.at(-1)!;
  const reapplied = applyReviewAttempt({
    previousReview: firstReview,
    attempt: lastAttempt,
    now: new Date(2026, 0, 25, 10, 0),
    factsVersion: state.factsVersion,
    priorAttempts: state.attempts,
  });
  assert.equal(reapplied.applied, false);
  assert.deepEqual(reapplied.review, firstReview);

  // 2) Doble COMPLETE_PRACTICE falla y no altera el repaso
  const doubleComplete = transitionGuestState(
    state,
    { type: "COMPLETE_PRACTICE" },
    { clock: localClock(2026, 1, 20, 10, 0) },
  );
  assert.equal(doubleComplete.valid, false);
  assert.equal(doubleComplete.reason, "invalid_step");
  assert.deepEqual(doubleComplete.state.nextReviews, state.nextReviews);

  // 3) Al recargar no se reaplica ningún intento
  const storageReload = memoryStorage();
  storageReload.setItem(GUEST_STORAGE_KEY, serializeGuestState(state));
  const reopened = openGuestStore(storageReload).state;
  assert.deepEqual(reopened.nextReviews, state.nextReviews);
  assert.equal(
    hasAttemptModifiedReview(
      reopened.nextReviews.presentarse,
      reopened.attempts.at(-1)!,
      reopened.attempts,
    ),
    true,
  );

  // 4) Dos pestañas a la vez en /revision pulsando COMPLETE_PRACTICE (Web Locks y respaldo sin locks)
  const day1 = localClock(2026, 1, 19, 10, 0);
  const pendingReviewStep = completeCycle(state, "presentarse", day1, {
    stopBeforeComplete: true,
  });
  assert.equal(pendingReviewStep.step.kind, "revision");
  assert.equal(pendingReviewStep.step.fromTurn, "transferencia");

  for (const locks of [queuedLocks(), null] as const) {
    const shared = memoryStorage();
    shared.setItem(GUEST_STORAGE_KEY, serializeGuestState(pendingReviewStep));
    const tabA = openGuestStore(shared);
    const tabB = openGuestStore(shared);

    const [outA, outB] = await Promise.all([
      executeAtomicGuestTransition(
        shared,
        tabA,
        { type: "COMPLETE_PRACTICE" },
        { locks, fence: null, ownerId: "tab-a", deps: { clock: day1 } },
      ),
      executeAtomicGuestTransition(
        shared,
        tabB,
        { type: "COMPLETE_PRACTICE" },
        { locks, fence: null, ownerId: "tab-b", deps: { clock: day1 } },
      ),
    ]);

    const successes = [outA, outB].filter((out) => out.result.valid);
    const refusals = [outA, outB].filter((out) => !out.result.valid);
    assert.equal(successes.length, 1);
    assert.equal(refusals.length, 1);
    assert.equal(refusals[0]!.result.reason, "invalid_step");

    const finalReview = readGuestStoreMemory(shared).state.nextReviews.presentarse!;
    // Avanzó 1 -> 3 una sola vez (jamás 1 -> 3 -> 7)
    assert.equal(finalReview.intervalDays, 3);
    assert.equal(finalReview.dueDate, "2026-01-22");
    assert.equal(
      new Set(finalReview.appliedAttemptIds).size,
      finalReview.appliedAttemptIds!.length,
    );
    assert.equal(finalReview.appliedAttemptIds!.length, 2);
  }

  // 5) Guardar en cuenta y recuperar: conserva intervalo de 3 días, no reaplica intentos recuperados y avanza a 7 días después
  state = apply(pendingReviewStep, [{ type: "COMPLETE_PRACTICE" }], day1);
  assert.equal(state.nextReviews.presentarse?.intervalDays, 3);

  const savedHistory = historyFromGuestState(state)!;
  assert.ok(parseHistory(structuredClone(savedHistory)));
  const recovered = guestStateFromHistory(savedHistory)!;
  assert.ok(recovered);

  const recoveredReview = recovered.nextReviews.presentarse!;
  assert.equal(recoveredReview.intervalDays, 3);
  assert.equal(recoveredReview.dueDate, "2026-01-22");
  assert.equal(recoveredReview.recommendedSupport, "sin-pistas");
  assert.equal(recoveredReview.appliedAttemptIds?.length, 2);

  // Al instalar lo recuperado en otro navegador, ningún intento recuperado puede modificar el repaso de nuevo
  const otherBrowser = memoryStorage();
  const replaced = await replaceStoredGuestState(otherBrowser, recovered, {
    locks: queuedLocks(),
    fence: null,
  });
  assert.equal(replaced.result.valid, true);
  for (const attempt of replaced.state.attempts.filter(
    (item) => item.turnKind === "transferencia",
  )) {
    const attemptReplay = applyReviewAttempt({
      previousReview: replaced.state.nextReviews.presentarse,
      attempt,
      now: new Date(2026, 0, 25, 10, 0),
      factsVersion: replaced.state.factsVersion,
      priorAttempts: replaced.state.attempts,
    });
    assert.equal(attemptReplay.applied, false);
    assert.equal(attemptReplay.review.intervalDays, 3);
    assert.equal(attemptReplay.review.dueDate, "2026-01-22");
  }

  // Guardar de vuelta desde lo recuperado sigue siendo válido y coherente con SavedHistory
  const roundTripped = historyFromGuestState(replaced.state)!;
  assert.ok(parseHistory(structuredClone(roundTripped)));
  assert.equal(roundTripped.repasos[0]!.fecha, "2026-01-22");
  assert.equal(roundTripped.repasos[0]!.apoyoRecomendado, "sin-pistas");

  // Nuevo ciclo en día distinto (+3 días, 22 ene) tras recuperar avanza 3 -> 7 días
  const day4 = localClock(2026, 1, 22, 10, 0);
  const afterRecoveryCycle = completeCycle(replaced.state, "presentarse", day4);
  assert.equal(afterRecoveryCycle.nextReviews.presentarse?.intervalDays, 7);
  assert.equal(afterRecoveryCycle.nextReviews.presentarse?.dueDate, "2026-01-29");
  assert.ok(parseHistory(historyFromGuestState(afterRecoveryCycle)));
});

test("un fallo de servicio o correcciones de escritura no penalizan ni alteran el intervalo", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const day1 = localClock(2026, 1, 19, 10, 0);
  let state = completeCycle(readyBase(day0), "explicar-proyecto", day0);
  state = completeCycle(state, "explicar-proyecto", day1); // intervalo 3, due 2026-01-22
  const reviewBefore = state.nextReviews["explicar-proyecto"]!;
  assert.equal(reviewBefore.intervalDays, 3);

  const failingTutor: TextTutor = {
    id: "failing-test-tutor",
    mode: "simulated",
    disclaimer: "fallo simulado",
    prepareQuestion() {
      throw new Error("ServiceUnavailable");
    },
    reviewAttempt() {
      throw new Error("Timeout");
    },
  };

  // Fallo al preparar pregunta en SELECT_SKILL: estado y repaso intactos
  const day4 = localClock(2026, 1, 22, 10, 0);
  const failedSelect = transitionGuestState(
    state,
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { clock: day4, tutor: failingTutor },
  );
  assert.equal(failedSelect.valid, false);
  assert.equal(failedSelect.reason, "tutor_failed");
  assert.deepEqual(failedSelect.state.nextReviews["explicar-proyecto"], reviewBefore);

  // Avanza hasta transferencia y provoca un fallo del tutor al enviar
  let inTransfer = apply(
    state,
    [{ type: "SELECT_SKILL", skill: "explicar-proyecto" }],
    day4,
  );
  const submitTurn = (draft: string) => {
    assert.ok("turnId" in inTransfer.step);
    const { turnId } = inTransfer.step;
    inTransfer = apply(
      inTransfer,
      [
        { type: "UPDATE_DRAFT", draft, turnId },
        { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
      ],
      day4,
    );
  };
  submitTurn("I migrated the payments service.");
  inTransfer = apply(inTransfer, [{ type: "START_RETRY" }], day4);
  submitTurn("Queries were slow, so I added indexes in PostgreSQL.");
  inTransfer = apply(inTransfer, [{ type: "START_TRANSFER" }], day4);
  assert.equal(inTransfer.step.kind, "transferencia");
  const transferTurnId = inTransfer.step.turnId;
  inTransfer = apply(
    inTransfer,
    [
      {
        type: "UPDATE_DRAFT",
        draft: "Queries was slow, so I put indexes in PostgreSQL.",
        turnId: transferTurnId,
      },
    ],
    day4,
  );

  const attemptsBefore = inTransfer.attempts.length;
  const failedSubmit = transitionGuestState(
    inTransfer,
    {
      type: "SUBMIT_ATTEMPT",
      submissionId: transferTurnId,
      turnId: transferTurnId,
    },
    { clock: day4, tutor: failingTutor },
  );
  assert.equal(failedSubmit.valid, false);
  assert.equal(failedSubmit.reason, "tutor_failed");
  assert.equal(failedSubmit.state.attempts.length, attemptsBefore);
  assert.equal(failedSubmit.state.step.kind, "transferencia");
  assert.equal(
    failedSubmit.state.step.draft,
    "Queries was slow, so I put indexes in PostgreSQL.",
  );
  assert.deepEqual(
    failedSubmit.state.nextReviews["explicar-proyecto"],
    reviewBefore,
  );
  assert.equal(
    failedSubmit.state.processedSubmissionIds.includes(transferTurnId),
    false,
  );

  // Al volver el servicio, el mismo envío funciona; tener correcciones en el texto no penaliza
  const recoveredSubmit = apply(
    failedSubmit.state,
    [
      {
        type: "SUBMIT_ATTEMPT",
        submissionId: transferTurnId,
        turnId: transferTurnId,
      },
      { type: "COMPLETE_PRACTICE" },
    ],
    day4,
  );
  const transferAttempt = recoveredSubmit.attempts.at(-1)!;
  assert.ok(transferAttempt.review.corrections.length > 0);
  assert.equal(
    recoveredSubmit.nextReviews["explicar-proyecto"]?.intervalDays,
    7,
  );
});

test("separa práctica inmediata, transferencia y retención en días reales, aparte del oral pendiente y sin notas ni niveles", () => {
  const day0 = localClock(2026, 1, 18, 9, 0);
  let state = completeCycle(readyBase(day0), "presentarse", day0);

  // Día 0 (1 ciclo): práctica inmediata = 2, transferencia = 1, retención = sin comprobar
  let summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.modality, "escrito");
  assert.equal(summary.oralStatus, "pendiente");
  assert.equal(summary.immediateCount, 2);
  assert.equal(summary.transferCount, 1);
  assert.equal(summary.retention.status, "sin-comprobar");
  assert.equal(summary.retention.returnDaysCount, 0);
  assert.equal(summary.sameDayRepeatCount, 0);

  // Repetir el mismo día NO acredita retención en días reales
  state = completeCycle(state, "presentarse", localClock(2026, 1, 18, 17, 0));
  summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.immediateCount, 4);
  assert.equal(summary.transferCount, 2);
  assert.equal(summary.sameDayRepeatCount, 1);
  assert.equal(summary.retention.status, "sin-comprobar");
  assert.equal(summary.retention.returnDaysCount, 0);

  // Practicar la OTRA habilidad en día distinto por primera vez tampoco acredita retención
  state = completeCycle(
    state,
    "explicar-proyecto",
    localClock(2026, 1, 19, 9, 0),
  );
  summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.bySkill.presentarse.retention.status, "sin-comprobar");
  assert.equal(
    summary.bySkill["explicar-proyecto"].retention.status,
    "sin-comprobar",
  );
  assert.equal(summary.retention.status, "sin-comprobar");

  // Volver en día distinto para la MISMA habilidad (presentarse, +1 día -> 19 ene, luego +3 días -> 22 ene, luego +7 días -> 29 ene)
  state = completeCycle(state, "presentarse", localClock(2026, 1, 19, 10, 0));
  summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.bySkill.presentarse.retention.status, "comprobada");
  assert.equal(summary.bySkill.presentarse.retention.returnDaysCount, 1);
  assert.equal(summary.bySkill.presentarse.retention.lastGapDays, 1);
  assert.equal(summary.retention.status, "comprobada");

  state = completeCycle(state, "presentarse", localClock(2026, 1, 22, 10, 0));
  summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.bySkill.presentarse.retention.returnDaysCount, 2);
  assert.equal(summary.bySkill.presentarse.retention.lastGapDays, 3);
  assert.equal(summary.bySkill.presentarse.retention.elapsedDaysSinceFirst, 4);

  state = completeCycle(state, "presentarse", localClock(2026, 1, 29, 10, 0));
  summary = summarizeWrittenProgress(state.attempts, state.factsVersion);
  assert.equal(summary.bySkill.presentarse.retention.returnDaysCount, 3);
  assert.equal(summary.bySkill.presentarse.retention.lastGapDays, 7);
  assert.equal(summary.bySkill.presentarse.retention.elapsedDaysSinceFirst, 11);
  assert.equal(summary.bySkill.presentarse.retention.latestSupport, "sin-pistas");

  // Sin notas, puntuaciones, métricas acústicas ni niveles oficiales de idioma
  const serialized = JSON.stringify({
    summary,
    nextReviews: state.nextReviews,
  });
  assert.doesNotMatch(
    serialized,
    /\b(?:A1|A2|B1|B2|C1|C2|pronunciationScore|intonationScore|cefr|grade|score)\b/i,
  );
});

test("datos guardados en esquema v2 previo (sin intervalDays ni appliedAttemptIds) siguen cargando y avanzan bien", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const done = completeCycle(readyBase(day0), "presentarse", day0);
  const legacyV2 = structuredClone(done) as unknown as Record<string, unknown>;
  const reviews = legacyV2.nextReviews as Record<
    string,
    Record<string, unknown>
  >;
  const step = legacyV2.step as { nextReview: Record<string, unknown> };
  delete reviews.presentarse!.intervalDays;
  delete reviews.presentarse!.progression;
  delete reviews.presentarse!.appliedAttemptIds;
  delete step.nextReview.intervalDays;
  delete step.nextReview.progression;
  delete step.nextReview.appliedAttemptIds;

  const loaded = deserializeGuestState(
    JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state: legacyV2 }),
  );
  assert.equal(loaded.status, "ok");
  assert.equal(
    resolveReviewIntervalDays(loaded.state.nextReviews.presentarse!),
    1,
  );
  assert.equal(
    evaluateScheduledReview(
      loaded.state.nextReviews.presentarse!,
      new Date(2026, 0, 19, 10, 0),
    ).dueState,
    "due_today",
  );

  // Avanza a 3 días al volver al día siguiente
  const nextDay = completeCycle(
    loaded.state,
    "presentarse",
    localClock(2026, 1, 19, 10, 0),
  );
  assert.equal(nextDay.nextReviews.presentarse?.intervalDays, 3);
  assert.equal(nextDay.nextReviews.presentarse?.dueDate, "2026-01-22");

  // Valores corruptos de intervalDays o appliedAttemptIds se rechazan sin borrar datos
  const corruptCases: Array<(draft: ReturnType<typeof JSON.parse>) => void> = [
    (d) => {
      d.nextReviews.presentarse.intervalDays = 5;
      d.step.nextReview.intervalDays = 5;
    },
    (d) => {
      d.nextReviews.presentarse.appliedAttemptIds = ["no-existe"];
      d.step.nextReview.appliedAttemptIds = ["no-existe"];
    },
    (d) => {
      const id = d.nextReviews.presentarse.lastAttemptId;
      d.nextReviews.presentarse.appliedAttemptIds = [id, id];
      d.step.nextReview.appliedAttemptIds = [id, id];
    },
  ];
  for (const mutate of corruptCases) {
    const draft = structuredClone(done);
    mutate(draft);
    const raw = JSON.stringify({
      schemaVersion: GUEST_SCHEMA_VERSION,
      state: draft,
    });
    assert.equal(deserializeGuestState(raw).status, "corrupt");
  }
});

function runInTimezone<T>(tz: string, code: string): T {
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: process.cwd(),
    env: { ...process.env, TZ: tz },
    encoding: "utf8",
  });
  return JSON.parse(out) as T;
}

test("zona horaria: un intervalo de 1 día nunca se convierte en 3 al abrir o recuperar en otra zona (incluidos datos v2 previos)", () => {
  // Creado en Europe/Madrid (UTC+1) el 19 ene a las 00:30 local (= 18 ene 23:30 UTC),
  // tras haber practicado el 18 ene y retroceder a 1 día con frase completa (dueDate 20 ene).
  const created = runInTimezone<{
    serialized: string;
    legacySerialized: string;
    history: unknown;
  }>(
    "Europe/Madrid",
    `
      import {
        createInitialGuestState,
        serializeGuestState,
        transitionGuestState,
      } from "./src/lib/practice/index.ts";
      import { historyFromGuestState } from "./src/lib/account/history.ts";

      function makeClock(iso) {
        let s = 0;
        return () => new Date(new Date(iso).getTime() + (++s) * 1000);
      }
      function run(state, actions, clock) {
        return actions.reduce((cur, act) => {
          const r = transitionGuestState(cur, act, { clock });
          if (!r.valid) throw new Error(act.type + ":" + r.reason);
          return r.state;
        }, state);
      }
      function cycle(state, clock, openFull) {
        let cur = run(state, [{ type: "SELECT_SKILL", skill: "presentarse" }], clock);
        for (const [next, isTransfer] of [["START_RETRY", false], ["START_TRANSFER", false], [null, true]]) {
          const turnId = cur.step.turnId;
          const acts = [];
          if (isTransfer && openFull) {
            acts.push({ type: "CHANGE_SUPPORT", level: "frase-completa", turnId });
          }
          acts.push(
            { type: "UPDATE_DRAFT", draft: "I have worked as a backend developer since 2021.", turnId },
            { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
          );
          if (next) acts.push({ type: next });
          cur = run(cur, acts, clock);
        }
        return run(cur, [{ type: "COMPLETE_PRACTICE" }], clock);
      }

      const day0 = makeClock("2026-01-17T10:00:00+01:00");
      let state = run(createInitialGuestState(), [
        { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
        { type: "PROCEED_TO_SKILLS" },
      ], day0);
      state = cycle(state, day0, false);
      const day1Early = makeClock("2026-01-19T00:30:00+01:00");
      state = cycle(state, day1Early, true); // reset a 1 día -> due 2026-01-20

      const legacy = structuredClone(state);
      delete legacy.nextReviews.presentarse.intervalDays;
      delete legacy.nextReviews.presentarse.scheduledDay;
      delete legacy.nextReviews.presentarse.progression;
      delete legacy.nextReviews.presentarse.appliedAttemptIds;
      delete legacy.step.nextReview.intervalDays;
      delete legacy.step.nextReview.scheduledDay;
      delete legacy.step.nextReview.progression;
      delete legacy.step.nextReview.appliedAttemptIds;
      for (const a of legacy.attempts) delete a.practiceDay;
      if (legacy.step.attempt) delete legacy.step.attempt.practiceDay;

      process.stdout.write(JSON.stringify({
        serialized: serializeGuestState(state),
        legacySerialized: serializeGuestState(legacy),
        history: historyFromGuestState(state),
      }));
    `,
  );

  for (const tz of ["Europe/Madrid", "America/Cancun", "UTC"] as const) {
    const inspected = runInTimezone<{
      currentInterval: number;
      legacyInterval: number;
      recoveredInterval: number;
    }>(
      tz,
      `
        import {
          deserializeGuestState,
          resolveReviewIntervalDays,
        } from "./src/lib/practice/index.ts";
        import { guestStateFromHistory, parseHistory } from "./src/lib/account/history.ts";

        const cur = deserializeGuestState(${JSON.stringify(created.serialized)});
        if (cur.status !== "ok") throw new Error("cur:" + cur.status);
        const leg = deserializeGuestState(${JSON.stringify(created.legacySerialized)});
        if (leg.status !== "ok") throw new Error("leg:" + leg.status);
        const parsed = parseHistory(${JSON.stringify(created.history)});
        if (!parsed) throw new Error("parseHistory failed");
        const rec = guestStateFromHistory(parsed);
        if (!rec) throw new Error("guestStateFromHistory failed");

        process.stdout.write(JSON.stringify({
          currentInterval: resolveReviewIntervalDays(cur.state.nextReviews.presentarse),
          legacyInterval: resolveReviewIntervalDays(leg.state.nextReviews.presentarse),
          recoveredInterval: resolveReviewIntervalDays(rec.nextReviews.presentarse),
        }));
      `,
    );

    assert.equal(inspected.currentInterval, 1, `current in ${tz}`);
    assert.equal(inspected.legacyInterval, 1, `legacy in ${tz}`);
    assert.equal(inspected.recoveredInterval, 1, `recovered in ${tz}`);
  }
});

test("zona horaria: cambiar de zona no acredita retención sin volver a practicar (nuevos y datos antiguos)", () => {
  // Dos ciclos el MISMO día natural en America/Cancun (18 ene 10:00 y 18 ene 20:30,
  // que en UTC/Madrid cae ya en 19 ene 01:30Z).
  const created = runInTimezone<{
    serialized: string;
    legacySerialized: string;
    history: unknown;
  }>(
    "America/Cancun",
    `
      import {
        createInitialGuestState,
        serializeGuestState,
        transitionGuestState,
      } from "./src/lib/practice/index.ts";
      import { historyFromGuestState } from "./src/lib/account/history.ts";

      function makeClock(iso) {
        let s = 0;
        return () => new Date(new Date(iso).getTime() + (++s) * 1000);
      }
      function run(state, actions, clock) {
        return actions.reduce((cur, act) => {
          const r = transitionGuestState(cur, act, { clock });
          if (!r.valid) throw new Error(act.type + ":" + r.reason);
          return r.state;
        }, state);
      }
      function cycle(state, clock) {
        let cur = run(state, [{ type: "SELECT_SKILL", skill: "presentarse" }], clock);
        for (const next of ["START_RETRY", "START_TRANSFER", null]) {
          const turnId = cur.step.turnId;
          const acts = [
            { type: "UPDATE_DRAFT", draft: "I have worked as a backend developer since 2021.", turnId },
            { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
          ];
          if (next) acts.push({ type: next });
          cur = run(cur, acts, clock);
        }
        return run(cur, [{ type: "COMPLETE_PRACTICE" }], clock);
      }

      const morning = makeClock("2026-01-18T10:00:00-05:00");
      const evening = makeClock("2026-01-18T20:30:00-05:00");
      let state = run(createInitialGuestState(), [
        { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
        { type: "PROCEED_TO_SKILLS" },
      ], morning);
      state = cycle(state, morning);
      state = cycle(state, evening);

      const legacy = structuredClone(state);
      for (const a of legacy.attempts) delete a.practiceDay;

      process.stdout.write(JSON.stringify({
        serialized: serializeGuestState(state),
        legacySerialized: serializeGuestState(legacy),
        history: historyFromGuestState(state),
      }));
    `,
  );

  for (const tz of ["Europe/Madrid", "America/Cancun", "UTC"] as const) {
    const inspected = runInTimezone<{
      currentStatus: string;
      currentReturns: number;
      legacyStatus: string;
      recoveredStatus: string;
    }>(
      tz,
      `
        import {
          deserializeGuestState,
          summarizeWrittenProgress,
        } from "./src/lib/practice/index.ts";
        import { guestStateFromHistory, parseHistory } from "./src/lib/account/history.ts";

        const cur = deserializeGuestState(${JSON.stringify(created.serialized)});
        const leg = deserializeGuestState(${JSON.stringify(created.legacySerialized)});
        const rec = guestStateFromHistory(parseHistory(${JSON.stringify(created.history)}));

        const curSum = summarizeWrittenProgress(cur.state.attempts, cur.state.factsVersion);
        const legSum = summarizeWrittenProgress(leg.state.attempts, leg.state.factsVersion);
        const recSum = summarizeWrittenProgress(rec.attempts, rec.factsVersion);

        process.stdout.write(JSON.stringify({
          currentStatus: curSum.retention.status,
          currentReturns: curSum.retention.returnDaysCount,
          legacyStatus: legSum.retention.status,
          recoveredStatus: recSum.retention.status,
        }));
      `,
    );

    assert.equal(inspected.currentStatus, "sin-comprobar", `current in ${tz}`);
    assert.equal(inspected.currentReturns, 0, `returns in ${tz}`);
    assert.equal(inspected.legacyStatus, "sin-comprobar", `legacy in ${tz}`);
    assert.equal(inspected.recoveredStatus, "sin-comprobar", `recovered in ${tz}`);
  }
});

test("una transferencia enviada a las 23:59 y cerrada a las 00:01 cuenta como mismo día", () => {
  const day0Morning = localClock(2026, 1, 18, 10, 0);
  const state = completeCycle(readyBase(day0Morning), "presentarse", day0Morning);
  assert.equal(state.nextReviews.presentarse?.intervalDays, 1);

  const day0Late = localClock(2026, 1, 18, 23, 59);
  const beforeClose = completeCycle(state, "presentarse", day0Late, {
    stopBeforeComplete: true,
  });

  const day1JustAfterMidnight = localClock(2026, 1, 19, 0, 1);
  const closed = apply(
    beforeClose,
    [{ type: "COMPLETE_PRACTICE" }],
    day1JustAfterMidnight,
  );
  assert.equal(closed.nextReviews.presentarse?.intervalDays, 1);
  assert.equal(
    closed.nextReviews.presentarse?.progression,
    "maintained_same_day",
  );
});

test("al recuperar de la cuenta, una transferencia de un ciclo abandonado no se marca como aplicada", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  // Ciclo 1: se envía la transferencia pero se abandona sin COMPLETE_PRACTICE
  const abandoned = completeCycle(readyBase(day0), "presentarse", day0, {
    stopBeforeComplete: true,
  });
  const abandonedTransferId = abandoned.attempts.at(-1)!.id;

  // Ciclo 2: se abandona explícitamente el ciclo 1 y se completa un ciclo real
  const restarted = apply(
    abandoned,
    [
      {
        type: "SELECT_SKILL",
        skill: "presentarse",
        abandonUnfinishedCycle: true,
      },
    ],
    localClock(2026, 1, 18, 12, 0),
  );
  let current = restarted;
  const clock2 = localClock(2026, 1, 18, 12, 5);
  for (const next of ["START_RETRY", "START_TRANSFER", null] as const) {
    assert.ok("turnId" in current.step);
    const { turnId } = current.step;
    current = apply(
      current,
      [
        {
          type: "UPDATE_DRAFT",
          draft: "I have worked as a backend developer since 2021.",
          turnId,
        },
        { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
      ],
      clock2,
    );
    if (next !== null) {
      current = apply(current, [{ type: next }], clock2);
    }
  }
  const completed = apply(current, [{ type: "COMPLETE_PRACTICE" }], clock2);
  assert.equal(
    completed.nextReviews.presentarse?.appliedAttemptIds?.includes(
      abandonedTransferId,
    ),
    false,
  );
  assert.equal(completed.nextReviews.presentarse?.appliedAttemptIds?.length, 1);

  const history = historyFromGuestState(completed)!;
  assert.ok(parseHistory(structuredClone(history)));
  const recovered = guestStateFromHistory(history)!;
  assert.ok(recovered);
  assert.equal(recovered.nextReviews.presentarse?.appliedAttemptIds?.length, 1);
  assert.equal(
    recovered.nextReviews.presentarse?.appliedAttemptIds?.[0],
    recovered.nextReviews.presentarse?.lastAttemptId,
  );
});

test("transferencia sin practiceDay (datos de main) enviada 18 ene 23:59 Madrid y cerrada 00:01 mantiene el intervalo en cualquier zona", () => {
  const prepared = runInTimezone<{ serialized: string }>(
    "Europe/Madrid",
    `
      import {
        createInitialGuestState,
        serializeGuestState,
        transitionGuestState,
      } from "./src/lib/practice/index.ts";

      function makeClock(iso) {
        let s = 0;
        return () => new Date(new Date(iso).getTime() + (++s) * 1000);
      }
      function run(state, actions, clock) {
        return actions.reduce((cur, act) => {
          const r = transitionGuestState(cur, act, { clock });
          if (!r.valid) throw new Error(act.type + ":" + r.reason);
          return r.state;
        }, state);
      }
      function submitCycle(state, clock, close) {
        let cur = run(state, [{ type: "SELECT_SKILL", skill: "presentarse" }], clock);
        for (const next of ["START_RETRY", "START_TRANSFER", null]) {
          const turnId = cur.step.turnId;
          cur = run(cur, [
            { type: "UPDATE_DRAFT", draft: "I have worked as a backend developer since 2021.", turnId },
            { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
            ...(next ? [{ type: next }] : []),
          ], clock);
        }
        return close ? run(cur, [{ type: "COMPLETE_PRACTICE" }], clock) : cur;
      }

      const day0 = makeClock("2026-01-18T10:00:00+01:00");
      let state = run(createInitialGuestState(), [
        { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
        { type: "PROCEED_TO_SKILLS" },
      ], day0);
      state = submitCycle(state, day0, true);
      // Segunda transferencia enviada el 18 ene 23:59 Madrid sin cerrar todavía
      const late = makeClock("2026-01-18T23:59:00+01:00");
      state = submitCycle(state, late, false);

      // Simula estado guardado por main: sin practiceDay, intervalDays ni scheduledDay
      const fromMain = structuredClone(state);
      for (const a of fromMain.attempts) delete a.practiceDay;
      delete fromMain.step.attempt.practiceDay;
      delete fromMain.nextReviews.presentarse.intervalDays;
      delete fromMain.nextReviews.presentarse.scheduledDay;
      delete fromMain.nextReviews.presentarse.progression;
      delete fromMain.nextReviews.presentarse.appliedAttemptIds;

      process.stdout.write(JSON.stringify({ serialized: serializeGuestState(fromMain) }));
    `,
  );

  for (const tz of ["Europe/Madrid", "America/Cancun", "UTC"] as const) {
    const result = runInTimezone<{
      intervalDays: number | undefined;
      progression: string | undefined;
    }>(
      tz,
      `
        import {
          deserializeGuestState,
          transitionGuestState,
        } from "./src/lib/practice/index.ts";

        const loaded = deserializeGuestState(${JSON.stringify(prepared.serialized)});
        if (loaded.status !== "ok") throw new Error(loaded.status);
        const closed = transitionGuestState(
          loaded.state,
          { type: "COMPLETE_PRACTICE" },
          { clock: () => new Date("2026-01-19T00:01:00+01:00") },
        );
        if (!closed.valid) throw new Error(closed.reason);
        const review = closed.state.nextReviews.presentarse;
        process.stdout.write(JSON.stringify({
          intervalDays: review?.intervalDays,
          progression: review?.progression,
        }));
      `,
    );

    assert.equal(result.intervalDays, 1, `intervalDays in ${tz}`);
    assert.equal(result.progression, "maintained_same_day", `progression in ${tz}`);
  }
});

test("historial real generado por origin/main conserva todos los intentos y repasos con retención sin comprobar", () => {
  const fixturePath = new URL("./fixtures/origin-main-history.json", import.meta.url);
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    readonly guestEnvelope: { readonly state: { readonly attempts: readonly unknown[]; readonly nextReviews: Record<string, unknown> } };
    readonly accountHistory: { readonly intentos: readonly unknown[]; readonly repasos: readonly unknown[] };
  };
  const expectedAttempts = fixture.guestEnvelope.state.attempts.length;
  const expectedReviews = Object.keys(fixture.guestEnvelope.state.nextReviews).length;
  assert.equal(expectedAttempts, 9);
  assert.equal(expectedReviews, 2);

  for (const tz of ["Europe/Madrid", "America/Cancun", "UTC"] as const) {
    const checked = runInTimezone<{
      guestStatus: string;
      guestAttempts: number;
      guestReviews: number;
      guestRetention: string;
      guestIntervals: number[];
      accountAttempts: number;
      accountReviews: number;
      accountRetention: string;
      accountIntervals: number[];
    }>(
      tz,
      `
        import { readFileSync } from "node:fs";
        import {
          deserializeGuestState,
          resolveReviewIntervalDays,
          summarizeWrittenProgress,
        } from "./src/lib/practice/index.ts";
        import { guestStateFromHistory, parseHistory } from "./src/lib/account/history.ts";

        const fixture = JSON.parse(readFileSync("tests/fixtures/origin-main-history.json", "utf8"));
        const guest = deserializeGuestState(JSON.stringify(fixture.guestEnvelope));
        if (guest.status !== "ok") throw new Error("guest:" + guest.status);

        const parsed = parseHistory(fixture.accountHistory);
        if (!parsed) throw new Error("parseHistory failed");
        const recovered = guestStateFromHistory(parsed);
        if (!recovered) throw new Error("guestStateFromHistory failed");

        const guestSummary = summarizeWrittenProgress(guest.state.attempts, guest.state.factsVersion);
        const recSummary = summarizeWrittenProgress(recovered.attempts, recovered.factsVersion);

        process.stdout.write(JSON.stringify({
          guestStatus: guest.status,
          guestAttempts: guest.state.attempts.length,
          guestReviews: Object.keys(guest.state.nextReviews).length,
          guestRetention: guestSummary.retention.status,
          guestIntervals: Object.values(guest.state.nextReviews).map((r) => resolveReviewIntervalDays(r)),
          accountAttempts: recovered.attempts.length,
          accountReviews: Object.keys(recovered.nextReviews).length,
          accountRetention: recSummary.retention.status,
          accountIntervals: Object.values(recovered.nextReviews).map((r) => resolveReviewIntervalDays(r)),
        }));
      `,
    );

    assert.equal(checked.guestStatus, "ok", tz);
    assert.equal(checked.guestAttempts, expectedAttempts, tz);
    assert.equal(checked.guestReviews, expectedReviews, tz);
    assert.equal(checked.guestRetention, "sin-comprobar", tz);
    assert.deepEqual(checked.guestIntervals, [1, 1], tz);

    assert.equal(checked.accountAttempts, expectedAttempts, tz);
    assert.equal(checked.accountReviews, expectedReviews, tz);
    assert.equal(checked.accountRetention, "sin-comprobar", tz);
    assert.deepEqual(checked.accountIntervals, [1, 1], tz);
  }
});

test("el resultado no dice «Repasaste el mismo día» cuando falta el día de práctica de alguno de los intentos", () => {
  const day0 = localClock(2026, 1, 18, 10, 0);
  const first = completeCycle(readyBase(day0), "presentarse", day0);

  // Caso 1: mismo día conocido en ambos intentos -> sí dice «Repasaste el mismo día».
  const sameDayClock = localClock(2026, 1, 18, 18, 0);
  const sameDayClosed = completeCycle(first, "presentarse", sameDayClock);
  const sameDayReview = sameDayClosed.nextReviews.presentarse!;
  const sameDayText = describeReviewProgressionReason(
    sameDayReview,
    evaluateScheduledReview(sameDayReview, sameDayClock()),
    sameDayClosed.attempts,
  );
  assert.match(sameDayText, /Repasaste el mismo día/);

  // Caso 2: transferencia antigua sin practiceDay -> no afirma que fue el mismo día.
  const pending = completeCycle(first, "presentarse", localClock(2026, 1, 18, 23, 59), {
    stopBeforeComplete: true,
  });
  const legacyPending = structuredClone(pending);
  for (const attempt of legacyPending.attempts) {
    delete (attempt as { practiceDay?: string }).practiceDay;
  }
  assert.equal(legacyPending.step.kind, "revision");
  delete (legacyPending.step.attempt as { practiceDay?: string }).practiceDay;

  const closeClock = localClock(2026, 1, 20, 10, 0);
  const legacyClosed = apply(legacyPending, [{ type: "COMPLETE_PRACTICE" }], closeClock);
  const legacyReview = legacyClosed.nextReviews.presentarse!;
  const legacyAttempt = legacyClosed.attempts.find(
    (item) => item.id === legacyReview.lastAttemptId,
  );
  assert.equal(legacyReview.progression, "maintained_same_day");
  assert.equal(legacyAttempt?.practiceDay, undefined);

  const legacyText = describeReviewProgressionReason(
    legacyReview,
    evaluateScheduledReview(legacyReview, closeClock()),
    legacyClosed.attempts,
  );
  assert.equal(legacyText.includes("Repasaste el mismo día"), false);
  assert.match(legacyText, /día de práctica/i);

  // Caso 3: tras cerrar después de medianoche una transferencia antigua sin fecha,
  // repasar ese mismo día natural tampoco debe afirmar «Repasaste el mismo día».
  const afterMidnightClock = localClock(2026, 1, 19, 0, 1);
  const closedAfterMidnight = apply(
    legacyPending,
    [{ type: "COMPLETE_PRACTICE" }],
    afterMidnightClock,
  );
  const laterSameDayClock = localClock(2026, 1, 19, 10, 0);
  const practicedLater = completeCycle(
    closedAfterMidnight,
    "presentarse",
    laterSameDayClock,
  );
  const laterReview = practicedLater.nextReviews.presentarse!;
  const laterAttempt = practicedLater.attempts.find(
    (item) => item.id === laterReview.lastAttemptId,
  );
  assert.equal(laterReview.progression, "maintained_same_day");
  assert.equal(laterAttempt?.practiceDay, "2026-01-19");

  const laterText = describeReviewProgressionReason(
    laterReview,
    evaluateScheduledReview(laterReview, laterSameDayClock()),
    practicedLater.attempts,
  );
  assert.equal(laterText.includes("Repasaste el mismo día"), false);
  assert.match(laterText, /día de práctica/i);

  // Caso 4: un repaso adicional ese mismo día (ya con ambos días conocidos) sí lo dice.
  const secondSameDayClock = localClock(2026, 1, 19, 15, 0);
  const practicedAgain = completeCycle(
    practicedLater,
    "presentarse",
    secondSameDayClock,
  );
  const againReview = practicedAgain.nextReviews.presentarse!;
  const againText = describeReviewProgressionReason(
    againReview,
    evaluateScheduledReview(againReview, secondSameDayClock()),
    practicedAgain.attempts,
  );
  assert.match(againText, /Repasaste el mismo día/);
});
