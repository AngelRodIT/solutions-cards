import type { SkillSlug, SupportLevelId } from "../skills.ts";
import {
  REVIEW_INTERVAL_DAYS,
  type Clock,
  type GuestPracticeState,
  type NextReviewItem,
  type PracticeAttempt,
  type ReviewIntervalDays,
  type ReviewProgressionOutcome,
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
 * Resuelve el intervalo vigente (1, 3 o 7 días) para un repaso.
 * Si proviene de datos previos a P5 o recuperados desde la cuenta (sin columna
 * de intervalo), lo deduce de `fecha` y `programadoEn`.
 */
export function resolveReviewIntervalDays(
  review: Pick<
    NextReviewItem,
    | "skill"
    | "dueDate"
    | "scheduledAt"
    | "recommendedSupport"
    | "lastAttemptId"
    | "intervalDays"
  >,
  attempts?: readonly PracticeAttempt[],
): ReviewIntervalDays {
  if (isReviewIntervalDays(review.intervalDays)) {
    return review.intervalDays;
  }
  if (!isValidIsoCalendarDate(review.dueDate)) {
    return 1;
  }
  const scheduled = new Date(review.scheduledAt);
  if (Number.isNaN(scheduled.getTime())) {
    return 1;
  }
  const localDiff = diffCalendarDays(toLocalIsoDate(scheduled), review.dueDate);
  if (isReviewIntervalDays(localDiff)) {
    return localDiff;
  }
  if (localDiff <= 1) {
    return 1;
  }
  if (localDiff >= 6) {
    return 7;
  }
  if (localDiff >= 4) {
    return 3;
  }
  // localDiff === 2 puede ocurrir por un cambio de huso horario entre 1 y 3 días.
  if (review.recommendedSupport === "sin-pistas") {
    return 3;
  }
  if (attempts !== undefined) {
    const lastAttempt = attempts.find((item) => item.id === review.lastAttemptId);
    const cutoff = lastAttempt?.createdAt ?? review.scheduledAt;
    const transferDays = new Set(
      attempts
        .filter(
          (item) =>
            item.skill === review.skill &&
            item.turnKind === "transferencia" &&
            item.createdAt <= cutoff,
        )
        .map((item) => toLocalIsoDate(new Date(item.createdAt))),
    );
    if (transferDays.size >= 2) {
      return 3;
    }
  }
  return 1;
}

/**
 * Día natural (YYYY-MM-DD) en que se programó el repaso, independiente de la
 * zona horaria actual al derivarse de `dueDate - intervalDays`.
 */
export function getReviewScheduledDay(
  review: Pick<
    NextReviewItem,
    | "skill"
    | "dueDate"
    | "scheduledAt"
    | "recommendedSupport"
    | "lastAttemptId"
    | "intervalDays"
  >,
  attempts?: readonly PracticeAttempt[],
): string {
  const intervalDays = resolveReviewIntervalDays(review, attempts);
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

  const today = toLocalIsoDate(now);
  let intervalDays: ReviewIntervalDays;
  let progression: ReviewProgressionOutcome;

  if (previousReview === undefined || previousReview.skill !== attempt.skill) {
    intervalDays = 1;
    progression = "initial";
  } else {
    const previousInterval = resolveReviewIntervalDays(
      previousReview,
      priorAttempts,
    );
    const previousScheduledDay = getReviewScheduledDay(
      previousReview,
      priorAttempts,
    );

    if (attempt.maxSupportSeen === "frase-completa") {
      intervalDays = 1;
      progression = "reset_full_sentence";
    } else if (
      attempt.maxSupportSeen === "sin-pistas" &&
      today > previousScheduledDay
    ) {
      intervalDays = nextReviewIntervalDays(previousInterval);
      progression =
        previousInterval === 7 ? "maintained_max" : "advanced";
    } else if (attempt.maxSupportSeen === "palabras-clave") {
      intervalDays = previousInterval;
      progression = "maintained_keywords";
    } else {
      intervalDays = previousInterval;
      progression = "maintained_same_day";
    }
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
    dueDate: computeNextReviewDate(now, intervalDays),
    scheduledAt: now.toISOString(),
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

export type ReviewDueState =
  | "overdue"
  | "due_today"
  | "due_tomorrow"
  | "upcoming";

export interface EvaluatedReview {
  readonly review: NextReviewItem;
  readonly intervalDays: ReviewIntervalDays;
  readonly dueState: ReviewDueState;
  readonly daysUntilDue: number;
  readonly scheduledDay: string;
  readonly dayLabel: string;
  readonly intervalLabel: string;
  readonly nextMilestoneDays: ReviewIntervalDays | null;
  readonly statusSummaryEs: string;
}

/**
 * Calcula al abrir o mostrar la sesión si cada repaso está vencido, toca hoy,
 * mañana o en días posteriores, sin tareas programadas.
 */
export function evaluateScheduledReview(
  review: NextReviewItem,
  now: Date,
  attempts?: readonly PracticeAttempt[],
): EvaluatedReview {
  const today = toLocalIsoDate(now);
  const intervalDays = resolveReviewIntervalDays(review, attempts);
  const scheduledDay = getReviewScheduledDay(review, attempts);
  const daysUntilDue = diffCalendarDays(today, review.dueDate);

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
    review,
    intervalDays,
    dueState,
    daysUntilDue,
    scheduledDay,
    dayLabel: describeReviewDayLabel(review.dueDate, now, intervalDays),
    intervalLabel: `Día ${intervalDays}`,
    nextMilestoneDays:
      intervalDays === 1 ? 3 : intervalDays === 3 ? 7 : null,
    statusSummaryEs,
  };
}

export function listEvaluatedReviews(
  nextReviews: GuestPracticeState["nextReviews"],
  now: Date,
  attempts?: readonly PracticeAttempt[],
): readonly EvaluatedReview[] {
  return Object.values(nextReviews)
    .filter((item): item is NextReviewItem => item !== undefined)
    .map((review) => evaluateScheduledReview(review, now, attempts))
    .sort((a, b) => a.review.dueDate.localeCompare(b.review.dueDate));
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

function attemptLocalDay(attempt: PracticeAttempt): string {
  const date = new Date(attempt.createdAt);
  return Number.isNaN(date.getTime()) ? "" : toLocalIsoDate(date);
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
    const day = attemptLocalDay(attempt);
    if (!isValidIsoCalendarDate(day)) {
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
        .map(attemptLocalDay)
        .filter((day) => isValidIsoCalendarDate(day)),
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
        .filter((item) => attemptLocalDay(item) === lastDay)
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

export { REVIEW_INTERVAL_DAYS };
