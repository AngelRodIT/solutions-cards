import type { ChosenFault } from "../agent-handoff/types.ts";
import type { SkillSlug, SupportLevelId } from "../skills.ts";
import {
  REVIEW_INTERVAL_DAYS,
  type Clock,
  type GuestPracticeState,
  type NextReviewItem,
  type PracticeAttempt,
  type ReviewIntervalDays,
  type ReviewProgressionOutcome,
  type SavedAgentFault,
} from "./types.ts";

export const defaultClock: Clock = () => new Date();

const MS_PER_DAY = 86_400_000;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function isReviewIntervalDays(
  value: unknown,
): value is ReviewIntervalDays {
  return value === 1 || value === 3 || value === 7;
}

export function isReviewProgressionOutcome(
  value: unknown,
): value is ReviewProgressionOutcome {
  return (
    value === "initial" ||
    value === "advanced" ||
    value === "maintained_max" ||
    value === "maintained_same_day" ||
    value === "maintained_keywords" ||
    value === "reset_full_sentence"
  );
}

export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function parseIsoCalendarDateUtc(isoDate: string): Date {
  const [yearStr, monthStr, dayStr] = isoDate.split("-");
  return new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)),
  );
}

export function addCalendarDays(isoDate: string, deltaDays: number): string {
  const parsed = parseIsoCalendarDateUtc(isoDate);
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  const year = parsed.getUTCFullYear();
  const month = pad2(parsed.getUTCMonth() + 1);
  const day = pad2(parsed.getUTCDate());
  return `${year}-${month}-${day}`;
}

export function diffCalendarDays(
  fromIsoDate: string,
  toIsoDate: string,
): number {
  const fromMs = parseIsoCalendarDateUtc(fromIsoDate).getTime();
  const toMs = parseIsoCalendarDateUtc(toIsoDate).getTime();
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function computeNextReviewDate(
  now: Date,
  intervalDays: ReviewIntervalDays = 1,
): string {
  const nextLocal = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + intervalDays,
  );
  return toLocalIsoDate(nextLocal);
}

export function nextReviewIntervalDays(
  current: ReviewIntervalDays,
): ReviewIntervalDays {
  switch (current) {
    case 1:
      return 3;
    case 3:
      return 7;
    case 7:
      return 7;
    default: {
      const _exhaustive: never = current;
      return _exhaustive;
    }
  }
}

export function formatIntervalDaysEs(days: ReviewIntervalDays): string {
  return days === 1 ? "1 día" : `${days} días`;
}

export function formatElapsedDaysEs(days: number): string {
  const abs = Math.abs(days);
  return abs === 1 ? "1 día" : `${abs} días`;
}

export function formatReviewDateShortEs(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(parseIsoCalendarDateUtc(isoDate));
}

export function formatReviewDateEs(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parseIsoCalendarDateUtc(isoDate));
}

export function describeReviewDayLabel(
  dueDate: string,
  now: Date,
  intervalDays?: ReviewIntervalDays,
): string {
  const tomorrow = computeNextReviewDate(now, 1);
  if (dueDate === tomorrow) {
    return `Mañana · ${formatReviewDateShortEs(dueDate)}`;
  }
  const today = toLocalIsoDate(now);
  if (dueDate === today) {
    return `Hoy · ${formatReviewDateShortEs(dueDate)}`;
  }
  if (dueDate < today) {
    return `Pendiente · ${formatReviewDateShortEs(dueDate)}`;
  }
  if (intervalDays !== undefined) {
    return `${formatReviewDateShortEs(dueDate)} · Día ${intervalDays}`;
  }
  return formatReviewDateEs(dueDate);
}

/**
 * Devuelve el intervalo fijado (1, 3 o 7 días) para un repaso.
 * Para datos antiguos sin intervalo guardado usa el valor conservador (1 día),
 * sin recalcularlo a partir de la zona horaria actual.
 */
export function resolveReviewIntervalDays(
  review: Pick<NextReviewItem, "intervalDays">,
): ReviewIntervalDays {
  return isReviewIntervalDays(review.intervalDays) ? review.intervalDays : 1;
}

/**
 * Día natural (YYYY-MM-DD) en que se fijó el repaso, independiente de la
 * zona horaria actual. Para datos antiguos sin `scheduledDay`, se deriva por
 * aritmética de calendario desde `dueDate - intervalDays`.
 */
export function getReviewScheduledDay(
  review: Pick<NextReviewItem, "dueDate" | "intervalDays" | "scheduledDay">,
): string {
  if (isValidIsoCalendarDate(review.scheduledDay)) {
    return review.scheduledDay;
  }
  const intervalDays = resolveReviewIntervalDays(review);
  return addCalendarDays(review.dueDate, -intervalDays);
}

export function getAppliedReviewAttemptIds(
  review: Pick<NextReviewItem, "lastAttemptId" | "appliedAttemptIds">,
): readonly string[] {
  if (review.appliedAttemptIds === undefined) {
    return [review.lastAttemptId];
  }
  if (review.appliedAttemptIds.includes(review.lastAttemptId)) {
    return review.appliedAttemptIds;
  }
  return [...review.appliedAttemptIds, review.lastAttemptId];
}

export function hasAttemptModifiedReview(
  review: NextReviewItem | undefined,
  attempt: Pick<PracticeAttempt, "id" | "submissionId">,
  attempts?: readonly PracticeAttempt[],
): boolean {
  if (review === undefined) {
    return false;
  }
  const appliedIds = getAppliedReviewAttemptIds(review);
  if (review.lastAttemptId === attempt.id || appliedIds.includes(attempt.id)) {
    return true;
  }
  if (attempts !== undefined) {
    const appliedSet = new Set(appliedIds);
    return attempts.some(
      (item) =>
        appliedSet.has(item.id) && item.submissionId === attempt.submissionId,
    );
  }
  return false;
}

export interface ApplyReviewAttemptInput {
  readonly previousReview: NextReviewItem | undefined;
  readonly attempt: PracticeAttempt;
  readonly now: Date;
  readonly factsVersion: number;
  readonly priorAttempts?: readonly PracticeAttempt[];
}

export interface ApplyReviewAttemptResult {
  readonly review: NextReviewItem;
  readonly applied: boolean;
}

function computeNextInterval(input: {
  readonly previousInterval: ReviewIntervalDays;
  readonly previousScheduledDay: string;
  readonly maxSupportSeen: SupportLevelId;
  readonly effectiveDay: string;
  readonly hasKnownPracticeDay: boolean;
}): {
  readonly intervalDays: ReviewIntervalDays;
  readonly progression: ReviewProgressionOutcome;
} {
  const {
    previousInterval,
    previousScheduledDay,
    maxSupportSeen,
    effectiveDay,
    hasKnownPracticeDay,
  } = input;

  if (maxSupportSeen === "frase-completa") {
    return { intervalDays: 1, progression: "reset_full_sentence" };
  }
  if (
    maxSupportSeen === "sin-pistas" &&
    hasKnownPracticeDay &&
    effectiveDay > previousScheduledDay
  ) {
    return {
      intervalDays: nextReviewIntervalDays(previousInterval),
      progression: previousInterval === 7 ? "maintained_max" : "advanced",
    };
  }
  if (maxSupportSeen === "palabras-clave") {
    return {
      intervalDays: previousInterval,
      progression: "maintained_keywords",
    };
  }
  return {
    intervalDays: previousInterval,
    progression: "maintained_same_day",
  };
}

/**
 * Regla de avance y retroceso entre 1, 3 y 7 días:
 * - Primer ciclo completado de la habilidad: 1 día.
 * - Si la pregunta nueva se respondió sin pistas en un día natural posterior al
 *   último repaso aplicado: avanza (1 -> 3 -> 7, tope en 7).
 * - Si necesitó frase completa: vuelve a 1 día.
 * - En otro caso (usó palabras clave o repitió el mismo día): se mantiene.
 *
 * Cada intento se aplica una sola vez (idempotente por `attempt.id` y `submissionId`).
 */
export function applyReviewAttempt(
  input: ApplyReviewAttemptInput,
): ApplyReviewAttemptResult {
  const { previousReview, attempt, now, factsVersion, priorAttempts } = input;

  if (
    previousReview !== undefined &&
    previousReview.skill === attempt.skill &&
    hasAttemptModifiedReview(previousReview, attempt, priorAttempts)
  ) {
    return { review: previousReview, applied: false };
  }

  // Usa el día natural fijado al enviar la transferencia para que cerrar tras
  // medianoche (23:59 -> 00:01) siga contando como el mismo día de práctica.
  // Si falta `practiceDay` (datos de main), no se deduce con la zona actual ni avanza.
  const hasKnownPracticeDay = isValidIsoCalendarDate(attempt.practiceDay);
  const effectiveDay = hasKnownPracticeDay
    ? attempt.practiceDay
    : toLocalIsoDate(now);
  let intervalDays: ReviewIntervalDays;
  let progression: ReviewProgressionOutcome;

  if (previousReview === undefined || previousReview.skill !== attempt.skill) {
    intervalDays = 1;
    progression = "initial";
  } else {
    const computed = computeNextInterval({
      previousInterval: resolveReviewIntervalDays(previousReview),
      previousScheduledDay: getReviewScheduledDay(previousReview),
      maxSupportSeen: attempt.maxSupportSeen,
      effectiveDay,
      hasKnownPracticeDay,
    });
    intervalDays = computed.intervalDays;
    progression = computed.progression;
  }

  const prevApplied =
    previousReview !== undefined && previousReview.skill === attempt.skill
      ? getAppliedReviewAttemptIds(previousReview).filter(
          (id) => previousReview.legacyWithoutAttempt !== true || id !== previousReview.lastAttemptId,
        )
      : [];

  const recommendedSupport: SupportLevelId =
    intervalDays === 1 ? "palabras-clave" : "sin-pistas";

  const review: NextReviewItem = {
    skill: attempt.skill,
    dueDate: addCalendarDays(effectiveDay, intervalDays),
    scheduledAt: now.toISOString(),
    scheduledDay: effectiveDay,
    modality: attempt.modality,
    recommendedSupport,
    lastAttemptId: attempt.id,
    factsVersion,
    intervalDays,
    progression,
    appliedAttemptIds: [...prevApplied, attempt.id],
  };

  return { review, applied: true };
}

export function createSavedAgentFault(
  fault: ChosenFault,
  now: Date,
): SavedAgentFault {
  const today = toLocalIsoDate(now);
  const isoNow = now.toISOString();
  return {
    id: fault.id,
    type: fault.type,
    said: fault.said,
    better: fault.better,
    reason: fault.reason,
    ...(fault.missed !== undefined ? { missed: fault.missed } : {}),
    ...(fault.factId !== undefined ? { factId: fault.factId } : {}),
    origin: fault.origin,
    savedAt: isoNow,
    savedDay: today,
    modality: "escrito",
    dueDate: addCalendarDays(today, 1),
    scheduledAt: isoNow,
    scheduledDay: today,
    intervalDays: 1,
    recommendedSupport: "palabras-clave",
    progression: "initial",
    reviewCount: 0,
    appliedSubmissionIds: [],
  };
}

export interface ApplyAgentFaultReviewInput {
  readonly fault: SavedAgentFault;
  readonly submissionId: string;
  readonly answer: string;
  readonly maxSupportSeen: SupportLevelId;
  readonly now: Date;
}

export interface ApplyAgentFaultReviewResult {
  readonly fault: SavedAgentFault;
  readonly applied: boolean;
}

/**
 * Aplica un repaso escrito de un fallo del agente reutilizando la misma regla
 * de intervalos 1 / 3 / 7 días que las habilidades. Idempotente por submissionId.
 */
export function applyAgentFaultReview(
  input: ApplyAgentFaultReviewInput,
): ApplyAgentFaultReviewResult {
  const { fault, submissionId, answer, maxSupportSeen, now } = input;
  if (fault.appliedSubmissionIds.includes(submissionId)) {
    return { fault, applied: false };
  }

  const today = toLocalIsoDate(now);
  const previousInterval = resolveReviewIntervalDays(fault);
  const previousScheduledDay = getReviewScheduledDay(fault);
  const { intervalDays, progression } = computeNextInterval({
    previousInterval,
    previousScheduledDay,
    maxSupportSeen,
    effectiveDay: today,
    hasKnownPracticeDay: true,
  });

  const recommendedSupport: SupportLevelId =
    intervalDays === 1 ? "palabras-clave" : "sin-pistas";
  const isoNow = now.toISOString();

  return {
    applied: true,
    fault: {
      ...fault,
      modality: "escrito",
      dueDate: addCalendarDays(today, intervalDays),
      scheduledAt: isoNow,
      scheduledDay: today,
      intervalDays,
      recommendedSupport,
      progression,
      reviewCount: fault.reviewCount + 1,
      lastReviewedAt: isoNow,
      lastPracticeDay: today,
      lastMaxSupportSeen: maxSupportSeen,
      lastAnswer: answer,
      appliedSubmissionIds: [...fault.appliedSubmissionIds, submissionId],
    },
  };
}

export type ReviewDueState =
  | "overdue"
  | "due_today"
  | "due_tomorrow"
  | "upcoming";

interface EvaluatedDueMetadata {
  readonly intervalDays: ReviewIntervalDays;
  readonly dueState: ReviewDueState;
  readonly daysUntilDue: number;
  readonly scheduledDay: string;
  readonly dayLabel: string;
  readonly intervalLabel: string;
  readonly nextMilestoneDays: ReviewIntervalDays | null;
  readonly statusSummaryEs: string;
}

export interface EvaluatedReview extends EvaluatedDueMetadata {
  readonly review: NextReviewItem;
}

export interface EvaluatedAgentFaultReview extends EvaluatedDueMetadata {
  readonly fault: SavedAgentFault;
}

function evaluateDueMetadata(
  item: Pick<NextReviewItem, "dueDate" | "intervalDays" | "scheduledDay">,
  now: Date,
): EvaluatedDueMetadata {
  const today = toLocalIsoDate(now);
  const intervalDays = resolveReviewIntervalDays(item);
  const scheduledDay = getReviewScheduledDay(item);
  const daysUntilDue = diffCalendarDays(today, item.dueDate);

  let dueState: ReviewDueState;
  let statusSummaryEs: string;

  if (daysUntilDue < 0) {
    dueState = "overdue";
    statusSummaryEs = `Vencido hace ${formatElapsedDaysEs(daysUntilDue)}`;
  } else if (daysUntilDue === 0) {
    dueState = "due_today";
    statusSummaryEs = "Toca repasar hoy";
  } else if (daysUntilDue === 1) {
    dueState = "due_tomorrow";
    statusSummaryEs = "Toca mañana";
  } else {
    dueState = "upcoming";
    statusSummaryEs = `Faltan ${formatElapsedDaysEs(daysUntilDue)}`;
  }

  return {
    intervalDays,
    dueState,
    daysUntilDue,
    scheduledDay,
    dayLabel: describeReviewDayLabel(item.dueDate, now, intervalDays),
    intervalLabel: `Día ${intervalDays}`,
    nextMilestoneDays:
      intervalDays === 1 ? 3 : intervalDays === 3 ? 7 : null,
    statusSummaryEs,
  };
}

/**
 * Calcula al abrir o mostrar la sesión si cada repaso está vencido, toca hoy,
 * mañana o en días posteriores, sin tareas programadas.
 */
export function evaluateScheduledReview(
  review: NextReviewItem,
  now: Date,
): EvaluatedReview {
  return {
    review,
    ...evaluateDueMetadata(review, now),
  };
}

export function listEvaluatedReviews(
  nextReviews: GuestPracticeState["nextReviews"],
  now: Date,
): readonly EvaluatedReview[] {
  return Object.values(nextReviews)
    .filter((item): item is NextReviewItem => item !== undefined)
    .map((review) => evaluateScheduledReview(review, now))
    .sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));
}

export function evaluateAgentFaultReview(
  fault: SavedAgentFault,
  now: Date,
): EvaluatedAgentFaultReview {
  return {
    fault,
    ...evaluateDueMetadata(fault, now),
  };
}

export function listEvaluatedAgentFaults(
  agentFaults: readonly SavedAgentFault[] | undefined,
  now: Date,
): readonly EvaluatedAgentFaultReview[] {
  if (agentFaults === undefined || agentFaults.length === 0) {
    return [];
  }
  return agentFaults
    .map((fault) => evaluateAgentFaultReview(fault, now))
    .sort(
      (a, b) =>
        a.fault.dueDate.localeCompare(b.fault.dueDate) ||
        a.fault.savedAt.localeCompare(b.fault.savedAt),
    );
}

export interface RealDayRetentionSummary {
  readonly status: "sin-comprobar" | "comprobada";
  readonly distinctTransferDays: readonly string[];
  readonly returnDaysCount: number;
  readonly sameDayRepeatCount: number;
  readonly elapsedDaysSinceFirst: number;
  readonly lastGapDays: number | null;
  readonly latestSupport: SupportLevelId | null;
  readonly hasMixedFactVersions: boolean;
}

export interface SkillWrittenEvidence {
  readonly skill: SkillSlug;
  readonly modality: "escrito";
  readonly immediateAttempts: readonly PracticeAttempt[];
  readonly transferAttempts: readonly PracticeAttempt[];
  readonly retention: RealDayRetentionSummary;
  readonly latestSupport: SupportLevelId | null;
}

export interface WrittenProgressSummary {
  readonly modality: "escrito";
  readonly oralStatus: "pendiente";
  readonly totalAttempts: number;
  readonly immediateCount: number;
  readonly transferCount: number;
  readonly sameDayRepeatCount: number;
  readonly distinctPracticeDays: readonly string[];
  readonly retention: RealDayRetentionSummary;
  readonly bySkill: Readonly<Record<SkillSlug, SkillWrittenEvidence>>;
}

/**
 * Día natural fijado al crear el intento. Si falta (datos antiguos), devuelve
 * `null` para no deducir días con la zona horaria actual ni fabricar retención.
 */
function fixedAttemptDay(attempt: PracticeAttempt): string | null {
  return isValidIsoCalendarDate(attempt.practiceDay)
    ? attempt.practiceDay
    : null;
}

function computeSkillRetention(
  transferAttempts: readonly PracticeAttempt[],
  currentFactsVersion: number,
): RealDayRetentionSummary {
  const sorted = [...transferAttempts].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const byDay = new Map<string, PracticeAttempt[]>();
  let sameDayRepeatCount = 0;

  for (const attempt of sorted) {
    const day = fixedAttemptDay(attempt);
    if (day === null) {
      continue;
    }
    const existing = byDay.get(day);
    if (existing === undefined) {
      byDay.set(day, [attempt]);
    } else {
      existing.push(attempt);
      sameDayRepeatCount += 1;
    }
  }

  const distinctTransferDays = [...byDay.keys()].sort();
  const returnDaysCount = Math.max(0, distinctTransferDays.length - 1);
  const firstDay = distinctTransferDays[0];
  const lastDay = distinctTransferDays.at(-1);
  const previousDay =
    distinctTransferDays.length >= 2
      ? distinctTransferDays[distinctTransferDays.length - 2]
      : undefined;

  const elapsedDaysSinceFirst =
    firstDay !== undefined && lastDay !== undefined
      ? diffCalendarDays(firstDay, lastDay)
      : 0;
  const lastGapDays =
    previousDay !== undefined && lastDay !== undefined
      ? diffCalendarDays(previousDay, lastDay)
      : null;

  const latestReturnAttempt =
    returnDaysCount > 0 && lastDay !== undefined
      ? byDay.get(lastDay)?.at(-1)
      : undefined;

  const versions = new Set(sorted.map((item) => item.factsVersion));
  const hasMixedFactVersions =
    versions.size > 1 ||
    sorted.some((item) => item.factsVersion !== currentFactsVersion);

  return {
    status: returnDaysCount > 0 ? "comprobada" : "sin-comprobar",
    distinctTransferDays,
    returnDaysCount,
    sameDayRepeatCount,
    elapsedDaysSinceFirst,
    lastGapDays,
    latestSupport: latestReturnAttempt?.maxSupportSeen ?? null,
    hasMixedFactVersions,
  };
}

function summarizeSkillEvidence(
  skill: SkillSlug,
  attempts: readonly PracticeAttempt[],
  currentFactsVersion: number,
): SkillWrittenEvidence {
  const skillAttempts = attempts.filter((item) => item.skill === skill);
  const immediateAttempts = skillAttempts.filter(
    (item) => item.turnKind === "intento" || item.turnKind === "reintento",
  );
  const transferAttempts = skillAttempts.filter(
    (item) => item.turnKind === "transferencia",
  );
  const retention = computeSkillRetention(
    transferAttempts,
    currentFactsVersion,
  );
  const sorted = [...skillAttempts].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

  return {
    skill,
    modality: "escrito",
    immediateAttempts,
    transferAttempts,
    retention,
    latestSupport: sorted.at(-1)?.maxSupportSeen ?? null,
  };
}

/**
 * Resume la evidencia escrita separando práctica inmediata (intento y reintento),
 * transferencia (pregunta nueva) y retención en días reales (volver en otro día
 * natural para la misma habilidad), aparte de la práctica oral pendiente.
 */
export function summarizeWrittenProgress(
  attempts: readonly PracticeAttempt[],
  currentFactsVersion: number,
): WrittenProgressSummary {
  const presentarse = summarizeSkillEvidence(
    "presentarse",
    attempts,
    currentFactsVersion,
  );
  const explicarProyecto = summarizeSkillEvidence(
    "explicar-proyecto",
    attempts,
    currentFactsVersion,
  );
  const skills = [presentarse, explicarProyecto] as const;

  const distinctPracticeDays = [
    ...new Set(
      attempts
        .map(fixedAttemptDay)
        .filter((day): day is string => day !== null),
    ),
  ].sort();

  const allTransferDays = [
    ...new Set(skills.flatMap((s) => s.retention.distinctTransferDays)),
  ].sort();

  // Solo cuentan como retención los días de retorno sobre una misma habilidad.
  const returnDaysSet = new Set<string>();
  let latestReturnAttempt: PracticeAttempt | undefined;
  let lastGapDays: number | null = null;
  let maxElapsed = 0;

  for (const skillEvidence of skills) {
    const days = skillEvidence.retention.distinctTransferDays;
    if (days.length >= 2) {
      for (const day of days.slice(1)) {
        returnDaysSet.add(day);
      }
      maxElapsed = Math.max(
        maxElapsed,
        skillEvidence.retention.elapsedDaysSinceFirst,
      );
      const lastDay = days.at(-1)!;
      const latestForSkill = [...skillEvidence.transferAttempts]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .filter((item) => fixedAttemptDay(item) === lastDay)
        .at(-1);
      if (
        latestForSkill !== undefined &&
        (latestReturnAttempt === undefined ||
          latestForSkill.createdAt > latestReturnAttempt.createdAt)
      ) {
        latestReturnAttempt = latestForSkill;
        lastGapDays = skillEvidence.retention.lastGapDays;
      }
    }
  }

  const sameDayRepeatCount =
    presentarse.retention.sameDayRepeatCount +
    explicarProyecto.retention.sameDayRepeatCount;

  const retention: RealDayRetentionSummary = {
    status: returnDaysSet.size > 0 ? "comprobada" : "sin-comprobar",
    distinctTransferDays: allTransferDays,
    returnDaysCount: returnDaysSet.size,
    sameDayRepeatCount,
    elapsedDaysSinceFirst: maxElapsed,
    lastGapDays,
    latestSupport: latestReturnAttempt?.maxSupportSeen ?? null,
    hasMixedFactVersions:
      presentarse.retention.hasMixedFactVersions ||
      explicarProyecto.retention.hasMixedFactVersions,
  };

  return {
    modality: "escrito",
    oralStatus: "pendiente",
    totalAttempts: attempts.length,
    immediateCount:
      presentarse.immediateAttempts.length +
      explicarProyecto.immediateAttempts.length,
    transferCount:
      presentarse.transferAttempts.length +
      explicarProyecto.transferAttempts.length,
    sameDayRepeatCount,
    distinctPracticeDays,
    retention,
    bySkill: {
      presentarse,
      "explicar-proyecto": explicarProyecto,
    },
  };
}

export function describeReviewProgressionReason(
  review: NextReviewItem,
  evaluated: EvaluatedReview,
  attempts: readonly Pick<PracticeAttempt, "id" | "practiceDay">[] = [],
): string {
  const intervalText = formatIntervalDaysEs(evaluated.intervalDays);

  switch (review.progression) {
    case "advanced":
      return evaluated.intervalDays === 3
        ? "Respondiste la pregunta nueva sin pistas en un día distinto: el intervalo avanzó a 3 días. Si repites sin pistas en otro día, pasará a 7 días."
        : "Respondiste la pregunta nueva sin pistas en un día distinto: el intervalo avanzó al máximo de 7 días.";
    case "maintained_max":
      return "Mantienes el intervalo de 7 días al responder la pregunta nueva sin pistas en otro día.";
    case "maintained_same_day": {
      const byId = new Map(attempts.map((item) => [item.id, item]));
      const appliedIds = getAppliedReviewAttemptIds(review);
      const currentAttempt = byId.get(review.lastAttemptId);
      const previousId = appliedIds
        .filter((id) => id !== review.lastAttemptId)
        .at(-1);
      const previousAttempt =
        previousId !== undefined ? byId.get(previousId) : undefined;
      if (
        !isValidIsoCalendarDate(currentAttempt?.practiceDay) ||
        !isValidIsoCalendarDate(previousAttempt?.practiceDay)
      ) {
        return `El intervalo se mantiene en ${intervalText}: no se conoce el día de práctica de ambos intentos, así que no se puede comprobar retención en otro día. Vuelve en otro día sin pistas para avanzar.`;
      }
      return `Repasaste el mismo día: el intervalo se mantiene en ${intervalText}. Repetir el mismo día no acredita retención en días reales; vuelve en otro día para avanzar.`;
    }
    case "maintained_keywords":
      return `Usaste palabras clave en la pregunta nueva: el intervalo se mantiene en ${intervalText} sin penalizar. Responder sin pistas en otro día lo hará avanzar.`;
    case "reset_full_sentence":
      return "Necesitaste la frase completa en la pregunta nueva: el intervalo vuelve a 1 día para reforzar antes de espaciar más.";
    case "initial":
    case undefined:
      return evaluated.intervalDays === 1
        ? "Primer ciclo completado de esta habilidad: tu próximo repaso queda a 1 día. Si en otro día respondes la pregunta nueva sin pistas, pasará a 3 días."
        : `Intervalo actual de ${intervalText}.`;
    default: {
      const _exhaustive: never = review.progression;
      return _exhaustive;
    }
  }
}

export { REVIEW_INTERVAL_DAYS };
