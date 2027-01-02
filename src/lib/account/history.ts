import { stripContactFragments } from "../cv/contact-filter.ts";
import { MAX_TARGET_ROLE_DISPLAY_LENGTH } from "../cv/limits.ts";
import { deriveTargetRoleLabel } from "../cv/validation.ts";
import {
  FACT_IDS,
  MAX_DRAFT_LENGTH,
  MAX_FACT_LENGTH,
  canProceedFromFacts,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  getAppliedReviewAttemptIds,
  getConfirmedFacts,
  hasUserWorkToLose,
  hasWorkToLoseOnReplaceCv,
  isReviewIntervalDays,
  isReviewProgressionOutcome,
  isSupportLevelId,
  isValidIsoCalendarDate,
  serializeGuestState,
  simulatedTextTutor,
  type AmbiguousDecision,
  type AttemptReview,
  type CaseId,
  type GuestPracticeState,
  type NextReviewItem,
  type PracticeAttempt,
  type PracticeFact,
  type PreparationSourceKind,
  type ReviewIntervalDays,
  type ReviewProgressionOutcome,
  type TurnKind,
} from "../practice/index.ts";
import { isSkillSlug, type SkillSlug, type SupportLevelId } from "../skills.ts";

export const MAX_SAVED_FACTS = 200;
export const MAX_SAVED_ATTEMPTS = 500;
export const MAX_HISTORY_BYTES = 2 * 1024 * 1024;
const MAX_REVIEW_BYTES = 30_000;
const MAX_REVIEW_ITEMS = 50;
const MAX_REVIEW_TEXT = 2_000;

export interface SavedFact {
  readonly id: string;
  readonly texto: string;
  readonly version: number;
  readonly ambiguo: boolean;
  readonly atribucion: "yo" | "equipo" | null;
  readonly pagina: number | null;
}

export interface SavedAttemptReview {
  readonly tutorMode: "simulated" | "bedrock";
  readonly disclaimer: string;
  readonly outcomeKind: "corrections_found" | "reference_comparison";
  readonly communicatedIdeas: readonly {
    readonly idea: string;
    readonly evidenceFragment: string;
  }[];
  readonly corrections: readonly {
    readonly before: string;
    readonly after: string;
    readonly reason: string;
  }[];
  readonly referenceSentenceEn: string;
  readonly untranslatedFacts: readonly string[];
  readonly nextTurnTip: string;
}

export interface SavedAttempt {
  readonly id: string;
  readonly habilidad: SkillSlug;
  readonly turno: TurnKind;
  readonly preguntaId: string;
  readonly preguntaEn: string;
  readonly modalidad: "escrito";
  readonly texto: string;
  readonly apoyoMaximo: SupportLevelId;
  readonly versionHechos: number;
  readonly creadoEn: string;
  readonly diaLocal?: string | null;
  readonly aplicadoARepaso?: boolean | null;
  readonly revision: SavedAttemptReview;
}

export interface SavedReview {
  readonly habilidad: SkillSlug;
  readonly fecha: string;
  readonly programadoEn: string;
  readonly modalidad: "escrito";
  readonly apoyoRecomendado: SupportLevelId;
  readonly intentoId: string;
  readonly versionHechos: number;
  readonly intervaloDias?: ReviewIntervalDays | null;
  readonly diaProgramado?: string | null;
  readonly progresion?: ReviewProgressionOutcome | null;
}

export interface SavedHistory {
  readonly caso: CaseId;
  readonly origen: PreparationSourceKind;
  readonly puesto: string;
  readonly decisionAmbigua: AmbiguousDecision;
  readonly versionHechos: number;
  readonly hechos: readonly SavedFact[];
  readonly intentos: readonly SavedAttempt[];
  readonly repasos: readonly SavedReview[];
}

type Fields = Record<string, unknown>;

function exactRecord(
  value: unknown,
  keys: readonly string[],
  optional: readonly string[] = [],
): Fields | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const own = Object.keys(value);
  if (
    !keys.every((key) => own.includes(key)) ||
    !own.every((key) => keys.includes(key) || optional.includes(key))
  ) {
    return null;
  }
  return value as Fields;
}

// PostgreSQL rechaza NUL y los sustitutos sueltos.
function isText(value: unknown, max: number, min = 0): value is string {
  return (
    typeof value === "string" &&
    value.length >= min &&
    value.length <= max &&
    !value.includes("\u0000") &&
    value.isWellFormed()
  );
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1_000_000;
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

function isList<T>(
  value: unknown,
  max: number,
  isItem: (item: unknown) => item is T,
): value is readonly T[] {
  return Array.isArray(value) && value.length <= max && value.every(isItem);
}

function isSavedFact(value: unknown): value is SavedFact {
  const fact = exactRecord(value, ["id", "texto", "version", "ambiguo", "atribucion", "pagina"]);
  return (
    fact !== null &&
    isText(fact.id, 100, 1) &&
    isText(fact.texto, MAX_FACT_LENGTH, 1) &&
    fact.texto.trim().length > 0 &&
    isCount(fact.version) &&
    typeof fact.ambiguo === "boolean" &&
    (fact.atribucion === null || fact.atribucion === "yo" || fact.atribucion === "equipo") &&
    (fact.pagina === null || isCount(fact.pagina))
  );
}

function isReviewText(value: unknown): value is string {
  return isText(value, MAX_REVIEW_TEXT);
}

function isIdea(value: unknown): value is SavedAttemptReview["communicatedIdeas"][number] {
  const item = exactRecord(value, ["idea", "evidenceFragment"]);
  return item !== null && isReviewText(item.idea) && isReviewText(item.evidenceFragment);
}

function isCorrection(value: unknown): value is SavedAttemptReview["corrections"][number] {
  const item = exactRecord(value, ["before", "after", "reason"]);
  return (
    item !== null &&
    isReviewText(item.before) &&
    isReviewText(item.after) &&
    isReviewText(item.reason)
  );
}

function isSavedAttemptReview(value: unknown): value is SavedAttemptReview {
  const review = exactRecord(value, [
    "tutorMode",
    "disclaimer",
    "outcomeKind",
    "communicatedIdeas",
    "corrections",
    "referenceSentenceEn",
    "untranslatedFacts",
    "nextTurnTip",
  ]);
  return (
    review !== null &&
    (review.tutorMode === "simulated" || review.tutorMode === "bedrock") &&
    isReviewText(review.disclaimer) &&
    (review.outcomeKind === "corrections_found" ||
      review.outcomeKind === "reference_comparison") &&
    isList(review.communicatedIdeas, MAX_REVIEW_ITEMS, isIdea) &&
    isList(review.corrections, MAX_REVIEW_ITEMS, isCorrection) &&
    isReviewText(review.referenceSentenceEn) &&
    isList(review.untranslatedFacts, MAX_REVIEW_ITEMS, isReviewText) &&
    isReviewText(review.nextTurnTip) &&
    new TextEncoder().encode(JSON.stringify(review)).length <= MAX_REVIEW_BYTES
  );
}

function isTurn(value: unknown): value is TurnKind {
  return value === "intento" || value === "reintento" || value === "transferencia";
}

function isSavedAttempt(value: unknown): value is SavedAttempt {
  const attempt = exactRecord(
    value,
    [
      "id",
      "habilidad",
      "turno",
      "preguntaId",
      "preguntaEn",
      "modalidad",
      "texto",
      "apoyoMaximo",
      "versionHechos",
      "creadoEn",
      "revision",
    ],
    ["diaLocal", "aplicadoARepaso"],
  );
  return (
    attempt !== null &&
    isText(attempt.id, 200, 1) &&
    isSkillSlug(attempt.habilidad) &&
    isTurn(attempt.turno) &&
    isText(attempt.preguntaId, 200, 1) &&
    isText(attempt.preguntaEn, 1_000) &&
    attempt.modalidad === "escrito" &&
    isText(attempt.texto, MAX_DRAFT_LENGTH, 1) &&
    isSupportLevelId(attempt.apoyoMaximo) &&
    isCount(attempt.versionHechos) &&
    isTimestamp(attempt.creadoEn) &&
    (attempt.diaLocal === undefined ||
      attempt.diaLocal === null ||
      isValidIsoCalendarDate(attempt.diaLocal)) &&
    (attempt.aplicadoARepaso === undefined ||
      attempt.aplicadoARepaso === null ||
      typeof attempt.aplicadoARepaso === "boolean") &&
    isSavedAttemptReview(attempt.revision)
  );
}

function isSavedReview(value: unknown): value is SavedReview {
  const review = exactRecord(
    value,
    [
      "habilidad",
      "fecha",
      "programadoEn",
      "modalidad",
      "apoyoRecomendado",
      "intentoId",
      "versionHechos",
    ],
    ["intervaloDias", "diaProgramado", "progresion"],
  );
  return (
    review !== null &&
    isSkillSlug(review.habilidad) &&
    isValidIsoCalendarDate(review.fecha) &&
    isTimestamp(review.programadoEn) &&
    review.modalidad === "escrito" &&
    isSupportLevelId(review.apoyoRecomendado) &&
    isText(review.intentoId, 200, 1) &&
    isCount(review.versionHechos) &&
    (review.intervaloDias === undefined ||
      review.intervaloDias === null ||
      isReviewIntervalDays(review.intervaloDias)) &&
    (review.diaProgramado === undefined ||
      review.diaProgramado === null ||
      isValidIsoCalendarDate(review.diaProgramado)) &&
    (review.progresion === undefined ||
      review.progresion === null ||
      isReviewProgressionOutcome(review.progresion))
  );
}

function allUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

/** Valida forma, tamaño y coherencia. Rechaza cualquier campo no declarado, como `owner_id`. */
export function parseHistory(value: unknown): SavedHistory | null {
  const history = exactRecord(value, [
    "caso",
    "origen",
    "puesto",
    "decisionAmbigua",
    "versionHechos",
    "hechos",
    "intentos",
    "repasos",
  ]);
  if (history === null) return null;

  const { caso, origen, puesto, decisionAmbigua, versionHechos, hechos, intentos, repasos } =
    history;
  if (
    (caso !== "daniela-rios" && caso !== "custom") ||
    (origen !== "none" &&
      origen !== "sample-pdf" &&
      origen !== "uploaded-pdf" &&
      origen !== "sin-cv") ||
    !isText(puesto, MAX_TARGET_ROLE_DISPLAY_LENGTH) ||
    puesto.includes("\n") ||
    (decisionAmbigua !== "pendiente" &&
      decisionAmbigua !== "yo" &&
      decisionAmbigua !== "equipo" &&
      decisionAmbigua !== "descartar") ||
    !isCount(versionHechos) ||
    !isList(hechos, MAX_SAVED_FACTS, isSavedFact) ||
    !isList(intentos, MAX_SAVED_ATTEMPTS, isSavedAttempt) ||
    !isList(repasos, 2, isSavedReview) ||
    hechos.length + intentos.length === 0
  ) {
    return null;
  }

  const attempts = new Map(intentos.map((attempt) => [attempt.id, attempt]));
  const coherent =
    allUnique(hechos.map((fact) => fact.id)) &&
    attempts.size === intentos.length &&
    allUnique(intentos.map((a) => JSON.stringify([a.creadoEn, a.preguntaId]))) &&
    allUnique(repasos.map((review) => review.habilidad)) &&
    intentos.every((attempt) => attempt.versionHechos <= versionHechos) &&
    repasos.every(
      (review) =>
        review.versionHechos <= versionHechos &&
        attempts.get(review.intentoId)?.habilidad === review.habilidad,
    );

  return coherent
    ? {
        caso,
        origen,
        puesto,
        decisionAmbigua,
        versionHechos,
        hechos,
        intentos: intentos.map((attempt) => ({
          ...attempt,
          diaLocal: attempt.diaLocal ?? null,
          aplicadoARepaso: attempt.aplicadoARepaso ?? null,
        })),
        repasos: repasos.map((review) => ({
          ...review,
          intervaloDias: review.intervaloDias ?? null,
          diaProgramado: review.diaProgramado ?? null,
          progresion: review.progresion ?? null,
        })),
      }
    : null;
}

function clean(value: string, max: number): string {
  return value.replaceAll("\u0000", "").slice(0, max).toWellFormed();
}

const SAMPLE_FACT_IDS = new Set<string>(Object.values(FACT_IDS));

function attributionSubsets(
  facts: readonly PracticeFact[],
): readonly (readonly PracticeFact[])[] {
  const team = facts.filter((fact) => fact.attribution === "equipo");
  const individual = facts.filter((fact) => fact.attribution !== "equipo");
  return [team, individual].filter(
    (subset) => subset.length > 0 && subset.length < facts.length,
  );
}

/**
 * Subconjuntos de los hechos confirmados actuales que pueden haber originado una
 * revisión del tutor simulado: nunca incluye hechos descartados ni textos antiguos.
 */
function candidateFactSubsets(
  state: GuestPracticeState,
  confirmedFacts: readonly PracticeFact[],
): readonly (readonly PracticeFact[])[] {
  if (confirmedFacts.length === 0) return [[]];
  const subsets: (readonly PracticeFact[])[] = [confirmedFacts];
  if (state.caseId !== "daniela-rios") {
    subsets.push(...attributionSubsets(confirmedFacts));
    return subsets;
  }

  const sample = confirmedFacts.filter((fact) => SAMPLE_FACT_IDS.has(fact.id));
  const other = confirmedFacts.filter((fact) => !SAMPLE_FACT_IDS.has(fact.id));
  const total = 1 << sample.length;
  for (let mask = 1; mask < total; mask += 1) {
    if (mask === total - 1 && other.length === 0) continue;
    const subset: PracticeFact[] = [];
    for (let index = 0; index < sample.length; index += 1) {
      if ((mask & (1 << index)) !== 0) subset.push(sample[index]!);
    }
    subsets.push(subset);
  }
  if (other.length > 0) {
    subsets.push(other, ...attributionSubsets(other));
  }
  return subsets;
}

function sameCorrection(
  a: AttemptReview["corrections"][number],
  b: AttemptReview["corrections"][number],
): boolean {
  return a.before === b.before && a.after === b.after && a.reason === b.reason;
}

/** La revisión que el tutor simulado daría hoy, solo con los hechos confirmados. */
function reviewWithCurrentFacts(
  attempt: PracticeAttempt,
  state: GuestPracticeState,
  confirmedFacts: readonly PracticeFact[],
): AttemptReview {
  const question = simulatedTextTutor.prepareQuestion({
    caseId: state.caseId,
    skill: attempt.skill,
    targetRole: state.targetRole,
    confirmedFacts,
    seenQuestionIds: [],
    turnKind: attempt.turnKind,
    factsVersion: state.factsVersion,
  });
  return simulatedTextTutor.reviewAttempt({
    caseId: state.caseId,
    question,
    confirmedFacts,
    text: attempt.text,
    supportUsed: attempt.maxSupportSeen,
  });
}

/**
 * Quita de la revisión lo que venga de un hecho que ya no está confirmado. Las ideas y los
 * hechos sin traducir son texto de hechos. La referencia, el consejo y las correcciones se
 * conservan si los hechos no cambiaron o si salen igual de algún subconjunto de los
 * confirmados actuales (por ejemplo, si después solo se añadió o restauró otro hecho).
 */
function reviewToSave(
  attempt: PracticeAttempt,
  state: GuestPracticeState,
  confirmedFacts: readonly PracticeFact[],
  factSubsets: readonly (readonly PracticeFact[])[],
): AttemptReview {
  const { review } = attempt;
  const confirmed = new Set(confirmedFacts.map((fact) => fact.text.trim()));
  const unchanged = attempt.factsVersion === state.factsVersion;
  let keepReference = unchanged || review.referenceSentenceEn === "";
  let keepTip = unchanged || review.nextTurnTip === "";
  const matchedCorrections = new Set<number>();

  if (!unchanged && review.tutorMode === "simulated") {
    for (const subset of factSubsets) {
      if (keepReference && keepTip && matchedCorrections.size === review.corrections.length) {
        break;
      }
      const candidate = reviewWithCurrentFacts(attempt, state, subset);
      if (!keepReference && candidate.referenceSentenceEn === review.referenceSentenceEn) {
        keepReference = true;
      }
      if (!keepTip && candidate.nextTurnTip === review.nextTurnTip) {
        keepTip = true;
      }
      review.corrections.forEach((item, index) => {
        if (
          !matchedCorrections.has(index) &&
          candidate.corrections.some((other) => sameCorrection(other, item))
        ) {
          matchedCorrections.add(index);
        }
      });
    }
  }

  const corrections = unchanged
    ? review.corrections
    : review.corrections.filter((_, index) => matchedCorrections.has(index));
  return {
    ...review,
    outcomeKind: corrections.length > 0 ? review.outcomeKind : "reference_comparison",
    communicatedIdeas: review.communicatedIdeas.filter((item) => confirmed.has(item.idea.trim())),
    corrections,
    referenceSentenceEn: keepReference ? review.referenceSentenceEn : "",
    untranslatedFacts: review.untranslatedFacts.filter((fact) => confirmed.has(fact.trim())),
    nextTurnTip: keepTip ? review.nextTurnTip : "",
  };
}

function toSavedAttempt(
  attempt: PracticeAttempt,
  review: AttemptReview,
  appliedToReview: boolean,
): SavedAttempt {
  const text = (value: string) => clean(value, MAX_REVIEW_TEXT);
  return {
    id: attempt.id,
    habilidad: attempt.skill,
    turno: attempt.turnKind,
    preguntaId: attempt.questionId,
    preguntaEn: clean(attempt.questionPromptEn, 1_000),
    modalidad: attempt.modality,
    texto: clean(attempt.text, MAX_DRAFT_LENGTH),
    apoyoMaximo: attempt.maxSupportSeen,
    versionHechos: attempt.factsVersion,
    creadoEn: attempt.createdAt,
    diaLocal: attempt.practiceDay ?? null,
    aplicadoARepaso: appliedToReview,
    revision: {
      tutorMode: review.tutorMode,
      disclaimer: text(review.disclaimer),
      outcomeKind: review.outcomeKind,
      communicatedIdeas: review.communicatedIdeas.slice(0, MAX_REVIEW_ITEMS).map((item) => ({
        idea: text(item.idea),
        evidenceFragment: text(item.evidenceFragment),
      })),
      corrections: review.corrections.slice(0, MAX_REVIEW_ITEMS).map((item) => ({
        before: text(item.before),
        after: text(item.after),
        reason: text(item.reason),
      })),
      referenceSentenceEn: text(review.referenceSentenceEn),
      untranslatedFacts: review.untranslatedFacts.slice(0, MAX_REVIEW_ITEMS).map(text),
      nextTurnTip: text(review.nextTurnTip),
    },
  };
}

/**
 * El puesto que se guardaría: la primera línea de la vacante sin datos de contacto,
 * recortada. Se filtra antes de recortar para que un correo cortado no se escape.
 */
export function roleToSave(state: GuestPracticeState): {
  readonly role: string;
  readonly contactRemoved: boolean;
} {
  const line =
    (state.vacancyText || state.targetRole)
      .split("\n")
      .map((part) => part.replace(/\s+/g, " ").trim())
      .find((part) => part.length > 0) ?? "";
  const { keptText, omittedFragments } = stripContactFragments(line);
  return {
    role: clean(deriveTargetRoleLabel(keptText), MAX_TARGET_ROLE_DISPLAY_LENGTH),
    contactRemoved: omittedFragments.length > 0,
  };
}

/**
 * Lo único que sale del navegador: hechos confirmados, intentos enviados, repasos y el
 * puesto. Devuelve null si todavía no hay nada que guardar.
 */
export function historyFromGuestState(state: GuestPracticeState): SavedHistory | null {
  const hechos: SavedFact[] = getConfirmedFacts(state.facts).map((fact) => ({
    id: fact.id,
    texto: clean(fact.text, MAX_FACT_LENGTH),
    version: fact.version,
    ambiguo: fact.ambiguous,
    atribucion: fact.attribution === "yo" || fact.attribution === "equipo" ? fact.attribution : null,
    pagina: fact.sourcePage ?? null,
  }));
  const confirmedFacts = getConfirmedFacts(state.facts);
  const factSubsets = candidateFactSubsets(state, confirmedFacts);
  const appliedReviewIds = new Set(
    Object.values(state.nextReviews).flatMap((item) =>
      item === undefined ? [] : getAppliedReviewAttemptIds(item),
    ),
  );
  const intentos = state.attempts.map((attempt) =>
    toSavedAttempt(
      attempt,
      reviewToSave(attempt, state, confirmedFacts, factSubsets),
      appliedReviewIds.has(attempt.id),
    ),
  );
  if (hechos.length + intentos.length === 0) return null;

  const attemptIds = new Set(intentos.map((attempt) => attempt.id));
  const repasos: SavedReview[] = Object.values(state.nextReviews)
    .filter((item): item is NextReviewItem => item !== undefined && attemptIds.has(item.lastAttemptId))
    .map((item) => ({
      habilidad: item.skill,
      fecha: item.dueDate,
      programadoEn: item.scheduledAt,
      modalidad: item.modality,
      apoyoRecomendado: item.recommendedSupport,
      intentoId: item.lastAttemptId,
      versionHechos: item.factsVersion,
      intervaloDias: item.intervalDays ?? null,
      diaProgramado: item.scheduledDay ?? null,
      progresion: item.progression ?? null,
    }));

  return {
    caso: state.caseId,
    origen: state.sourceKind,
    puesto: roleToSave(state).role,
    decisionAmbigua: state.ambiguousDecision,
    versionHechos: state.factsVersion,
    hechos,
    intentos,
    repasos,
  };
}

const RECOVERED_SOURCE = "Historial de tu cuenta";

function recoveredFacts(history: SavedHistory): readonly PracticeFact[] {
  const toFact = (fact: SavedFact): PracticeFact => ({
    id: fact.id,
    text: fact.texto,
    defaultText: fact.texto,
    sourceRef: RECOVERED_SOURCE,
    sourcePage: fact.pagina ?? undefined,
    sourceExcerpt: fact.texto,
    status: "confirmado",
    editable: true,
    ambiguous: fact.ambiguo,
    attribution: fact.atribucion ?? undefined,
    version: fact.version,
  });
  if (history.caso === "custom") return history.hechos.map(toFact);

  // El caso de ejemplo es público: lo no confirmado se reconstruye como descartado.
  const saved = new Map(history.hechos.map((fact) => [fact.id, fact]));
  const sample = createInitialGuestState().facts.map((initial): PracticeFact => {
    const fact = saved.get(initial.id);
    if (fact === undefined) {
      return {
        ...initial,
        status: "descartado",
        attribution: initial.ambiguous ? "descartar" : initial.attribution,
      };
    }
    saved.delete(initial.id);
    return {
      ...initial,
      text: fact.texto,
      status: "confirmado",
      attribution: fact.atribucion ?? undefined,
      version: fact.version,
    };
  });
  return [...sample, ...[...saved.values()].map(toFact)];
}

export function guestStateFromHistory(history: SavedHistory): GuestPracticeState | null {
  const ordered = [...history.intentos].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
  // Los identificadores locales se renumeran para que no choquen con turnos nuevos.
  const localIds = new Map(
    ordered.map((attempt, index) => [attempt.id, `attempt-${index + 1}-turn-${index + 1}`]),
  );
  const attempts: PracticeAttempt[] = ordered.map((attempt, index) => ({
    id: `attempt-${index + 1}-turn-${index + 1}`,
    submissionId: `turn-${index + 1}`,
    skill: attempt.habilidad,
    turnKind: attempt.turno,
    questionId: attempt.preguntaId,
    questionPromptEn: attempt.preguntaEn,
    modality: attempt.modalidad,
    text: attempt.texto,
    maxSupportSeen: attempt.apoyoMaximo,
    factsVersion: attempt.versionHechos,
    createdAt: attempt.creadoEn,
    ...(attempt.diaLocal ? { practiceDay: attempt.diaLocal } : {}),
    review: { ...attempt.revision, originalText: attempt.texto },
  }));

  const savedAppliedLocalIds = new Set(
    ordered
      .filter((attempt) => attempt.aplicadoARepaso === true)
      .map((attempt) => localIds.get(attempt.id))
      .filter((id): id is string => id !== undefined),
  );

  const nextReviews: Partial<Record<SkillSlug, NextReviewItem>> = {};
  for (const review of history.repasos) {
    const lastAttemptId = localIds.get(review.intentoId);
    if (lastAttemptId === undefined) return null;
    // Solo se marcan como aplicados el intento del repaso y los marcados
    // explícitamente al guardar; nunca una transferencia de un ciclo abandonado.
    const appliedAttemptIds = attempts
      .filter(
        (attempt) =>
          attempt.skill === review.habilidad &&
          (attempt.id === lastAttemptId || savedAppliedLocalIds.has(attempt.id)),
      )
      .map((attempt) => attempt.id);
    nextReviews[review.habilidad] = {
      skill: review.habilidad,
      dueDate: review.fecha,
      scheduledAt: review.programadoEn,
      modality: review.modalidad,
      recommendedSupport: review.apoyoRecomendado,
      lastAttemptId,
      factsVersion: review.versionHechos,
      ...(review.intervaloDias != null ? { intervalDays: review.intervaloDias } : {}),
      ...(review.diaProgramado ? { scheduledDay: review.diaProgramado } : {}),
      ...(review.progresion ? { progression: review.progresion } : {}),
      appliedAttemptIds,
    };
  }

  const base =
    history.caso === "daniela-rios" ? createInitialGuestState() : createEmptyGuestState();
  const state: GuestPracticeState = {
    ...base,
    caseId: history.caso,
    sourceKind: history.origen,
    targetRole: history.puesto,
    vacancyText: history.puesto,
    vacancyEditedByUser:
      history.caso === "custom" ? history.puesto.length > 0 : history.puesto !== base.targetRole,
    facts: recoveredFacts(history),
    ambiguousDecision: history.decisionAmbigua,
    factsVersion: history.versionHechos,
    attempts,
    nextReviews,
    processedSubmissionIds: attempts.map((attempt) => attempt.submissionId),
    turnCounter: attempts.length,
  };
  const ready: GuestPracticeState = {
    ...state,
    step: canProceedFromFacts(state) ? { kind: "pregunta" } : { kind: "hechos" },
  };
  return deserializeGuestState(serializeGuestState(ready)).status === "ok" ? ready : null;
}

/**
 * Antes de reemplazar: lo recién tecleado solo está en `state`, y lo corrupto o
 * de otra versión solo se ve en `raw`.
 */
export function hasLocalWorkToReplace(
  state: GuestPracticeState,
  raw: string | null,
): boolean {
  return hasLocalWork(serializeGuestState(state)) || hasLocalWork(raw);
}

/** True si escribir encima del contenido local actual haría perder algo. */
export function hasLocalWork(raw: string | null): boolean {
  const loaded = deserializeGuestState(raw);
  if (loaded.status === "empty") return false;
  if (loaded.status !== "ok") return true;
  return hasUserWorkToLose(loaded.state) || hasWorkToLoseOnReplaceCv(loaded.state);
}
