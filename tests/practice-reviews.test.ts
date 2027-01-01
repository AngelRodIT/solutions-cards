import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
    state.attempts,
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
    state.attempts,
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
    resolveReviewIntervalDays(
      loaded.state.nextReviews.presentarse!,
      loaded.state.attempts,
    ),
    1,
  );
  assert.equal(
    evaluateScheduledReview(
      loaded.state.nextReviews.presentarse!,
      new Date(2026, 0, 19, 10, 0),
      loaded.state.attempts,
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
