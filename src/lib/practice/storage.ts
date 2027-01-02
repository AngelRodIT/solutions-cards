import {
  MAX_REASON_LENGTH,
  MAX_SAVED_AGENT_FAULTS,
  MAX_SENTENCE_LENGTH,
} from "../agent-handoff/limits.ts";
import {
  isAgentFaultId,
  isFaultType,
  isSummaryOrigin,
} from "../agent-handoff/practice.ts";
import { MAX_CV_PAGES } from "../cv/limits.ts";
import { isSkillSlug, type SkillSlug } from "../skills.ts";
import {
  DANIELA_CASE,
  MAX_DRAFT_LENGTH,
  createEmptyGuestState,
} from "./sample-case.ts";
import {
  isReviewIntervalDays,
  isReviewProgressionOutcome,
  isValidIsoCalendarDate,
} from "./schedule.ts";
import { isSupportLevelId } from "./support.ts";
import type {
  AmbiguousDecision,
  AttemptReview,
  CvPageText,
  GuestPracticeState,
  NextReviewItem,
  OmittedContactItem,
  PracticeAttempt,
  PracticeFact,
  PracticeStep,
  PracticeTemplate,
  PreparationSourceKind,
  PreparedQuestion,
  SavedAgentFault,
  TurnKind,
} from "./types.ts";

export const GUEST_STORAGE_KEY = "solutions-cards.guest-session";
export const GUEST_SCHEMA_VERSION = 2 as const;
const LEGACY_V1_SCHEMA_VERSION = 1 as const;
const STORAGE_PROBE_KEY = "solutions-cards.__storage_probe__";

/** Toda clave de la app empieza así; borrar las enumera por este prefijo. */
export const APP_KEY_PREFIX = "solutions-cards.";

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistedGuestEnvelope {
  readonly schemaVersion: typeof GUEST_SCHEMA_VERSION;
  readonly state: GuestPracticeState;
}

export type DeserializeResult =
  | { readonly status: "empty"; readonly state: GuestPracticeState }
  | {
      readonly status: "ok";
      readonly state: GuestPracticeState;
      readonly migratedFromVersion?: 1;
    }
  | {
      readonly status: "incompatible_version";
      readonly foundVersion: unknown;
      readonly state: GuestPracticeState;
    }
  | {
      readonly status: "corrupt";
      readonly reason: string;
      readonly state: GuestPracticeState;
    };

export function listAppKeys(storage: StorageLike): readonly string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(APP_KEY_PREFIX)) {
      keys.push(key);
    }
  }
  return keys;
}

/** Una página que el importador podría haber producido. */
function isCvPageNumber(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_CV_PAGES
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isAmbiguousDecision(value: unknown): value is AmbiguousDecision {
  return (
    value === "pendiente" ||
    value === "yo" ||
    value === "equipo" ||
    value === "descartar"
  );
}

function isPreparationSourceKind(value: unknown): value is PreparationSourceKind {
  return (
    value === "none" ||
    value === "sample-pdf" ||
    value === "uploaded-pdf" ||
    value === "sin-cv"
  );
}

function isTurnKind(value: unknown): value is TurnKind {
  return (
    value === "intento" || value === "reintento" || value === "transferencia"
  );
}

function isCvPageText(value: unknown): value is CvPageText {
  if (!isRecord(value)) {
    return false;
  }
  return isCvPageNumber(value.pageNumber) && typeof value.text === "string";
}

function isOmittedContactItem(value: unknown): value is OmittedContactItem {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.text === "string" &&
    typeof value.sourceRef === "string" &&
    (value.sourcePage === undefined || isCvPageNumber(value.sourcePage)) &&
    (value.reason === undefined ||
      value.reason === "contact" ||
      value.reason === "too_short")
  );
}

function isGuidedAnswersTuple(
  value: unknown,
): value is readonly [string, string, string] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === "string" &&
    typeof value[1] === "string" &&
    typeof value[2] === "string"
  );
}

interface V1PracticeFact {
  readonly id: string;
  readonly text: string;
  readonly defaultText: string;
  readonly sourceRef: string;
  readonly status: "confirmado" | "pendiente" | "descartado";
  readonly editable: boolean;
  readonly ambiguous: boolean;
  readonly version: number;
}

function isV1PracticeFact(value: unknown): value is V1PracticeFact {
  if (!isRecord(value)) {
    return false;
  }
  const status = value.status;
  return (
    isNonEmptyString(value.id) &&
    typeof value.text === "string" &&
    typeof value.defaultText === "string" &&
    typeof value.sourceRef === "string" &&
    (status === "confirmado" ||
      status === "pendiente" ||
      status === "descartado") &&
    typeof value.editable === "boolean" &&
    typeof value.ambiguous === "boolean" &&
    typeof value.version === "number" &&
    Number.isInteger(value.version) &&
    value.version >= 1
  );
}

function isV2PracticeFact(value: unknown): value is PracticeFact {
  if (!isV1PracticeFact(value)) {
    return false;
  }
  const record = value as unknown as Record<string, unknown>;
  return (
    typeof record.sourceExcerpt === "string" &&
    (record.sourcePage === undefined || isCvPageNumber(record.sourcePage)) &&
    (record.attribution === undefined ||
      isAmbiguousDecision(record.attribution)) &&
    (record.origin === undefined ||
      record.origin === "sample" ||
      record.origin === "cv" ||
      record.origin === "guided" ||
      record.origin === "manual")
  );
}

function isPracticeTemplate(value: unknown): value is PracticeTemplate {
  return (
    isRecord(value) &&
    (value.attributionMode === "individual" ||
      value.attributionMode === "team" ||
      value.attributionMode === "mixed") &&
    typeof value.textEn === "string" &&
    isStringArray(value.connectorKeywordsEn) &&
    Array.isArray(value.segments) &&
    value.segments.every(
      (segment) =>
        isRecord(segment) &&
        (segment.kind === "text"
          ? typeof segment.text === "string"
          : segment.kind === "slot" &&
            typeof segment.id === "string" &&
            typeof segment.labelEs === "string"),
    )
  );
}

function isPreparedQuestion(value: unknown): value is PreparedQuestion {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.id) &&
    isSkillSlug(value.skill) &&
    isTurnKind(value.turnKind) &&
    typeof value.intent === "string" &&
    isNonEmptyString(value.promptEn) &&
    typeof value.promptEs === "string" &&
    isStringArray(value.expectedIdeas) &&
    typeof value.fullSentenceEn === "string" &&
    (value.template === undefined || isPracticeTemplate(value.template)) &&
    (value.technicalKeywords === undefined ||
      isStringArray(value.technicalKeywords)) &&
    isStringArray(value.keywordsEn) &&
    isStringArray(value.untranslatedFacts) &&
    typeof value.factsVersion === "number" &&
    Number.isInteger(value.factsVersion) &&
    Array.isArray(value.sourceFactVersions) &&
    value.sourceFactVersions.every(
      (ref) =>
        isRecord(ref) &&
        isNonEmptyString(ref.factId) &&
        typeof ref.version === "number" &&
        Number.isInteger(ref.version),
    )
  );
}

function isAttemptReview(value: unknown): value is AttemptReview {
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.tutorMode === "simulated" || value.tutorMode === "bedrock") &&
    typeof value.disclaimer === "string" &&
    (value.outcomeKind === "corrections_found" ||
      value.outcomeKind === "reference_comparison") &&
    typeof value.originalText === "string" &&
    Array.isArray(value.communicatedIdeas) &&
    value.communicatedIdeas.every(
      (item) =>
        isRecord(item) &&
        typeof item.idea === "string" &&
        typeof item.evidenceFragment === "string",
    ) &&
    Array.isArray(value.corrections) &&
    value.corrections.every(
      (item) =>
        isRecord(item) &&
        typeof item.before === "string" &&
        typeof item.after === "string" &&
        typeof item.reason === "string",
    ) &&
    typeof value.referenceSentenceEn === "string" &&
    (value.template === undefined || isPracticeTemplate(value.template)) &&
    isStringArray(value.untranslatedFacts) &&
    typeof value.nextTurnTip === "string"
  );
}

function isPracticeAttempt(value: unknown): value is PracticeAttempt {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.submissionId) &&
    isSkillSlug(value.skill) &&
    isTurnKind(value.turnKind) &&
    isNonEmptyString(value.questionId) &&
    typeof value.questionPromptEn === "string" &&
    value.modality === "escrito" &&
    typeof value.text === "string" &&
    isSupportLevelId(value.maxSupportSeen) &&
    typeof value.factsVersion === "number" &&
    Number.isInteger(value.factsVersion) &&
    isNonEmptyString(value.createdAt) &&
    (value.practiceDay === undefined ||
      isValidIsoCalendarDate(value.practiceDay)) &&
    isAttemptReview(value.review)
  );
}

function isNextReviewItem(value: unknown): value is NextReviewItem {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isSkillSlug(value.skill) &&
    isValidIsoCalendarDate(value.dueDate) &&
    isNonEmptyString(value.scheduledAt) &&
    value.modality === "escrito" &&
    isSupportLevelId(value.recommendedSupport) &&
    isNonEmptyString(value.lastAttemptId) &&
    typeof value.factsVersion === "number" &&
    Number.isInteger(value.factsVersion) &&
    (value.intervalDays === undefined ||
      isReviewIntervalDays(value.intervalDays)) &&
    (value.scheduledDay === undefined ||
      isValidIsoCalendarDate(value.scheduledDay)) &&
    (value.progression === undefined ||
      isReviewProgressionOutcome(value.progression)) &&
    (value.appliedAttemptIds === undefined ||
      (isStringArray(value.appliedAttemptIds) &&
        value.appliedAttemptIds.every((id) => id.length > 0))) &&
    (value.legacyWithoutAttempt === undefined ||
      typeof value.legacyWithoutAttempt === "boolean")
  );
}

function isSavedAgentFault(value: unknown): value is SavedAgentFault {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isAgentFaultId(value.id) &&
    isFaultType(value.type) &&
    isNonEmptyString(value.said) &&
    value.said.trim().length > 0 &&
    value.said.length <= MAX_SENTENCE_LENGTH &&
    isNonEmptyString(value.better) &&
    value.better.trim().length > 0 &&
    value.better.length <= MAX_SENTENCE_LENGTH &&
    isNonEmptyString(value.reason) &&
    value.reason.trim().length > 0 &&
    value.reason.length <= MAX_REASON_LENGTH &&
    (value.missed === undefined ||
      (isNonEmptyString(value.missed) &&
        value.missed.trim().length > 0 &&
        value.missed.length <= MAX_SENTENCE_LENGTH)) &&
    (value.factId === undefined || isNonEmptyString(value.factId)) &&
    isSummaryOrigin(value.origin) &&
    isNonEmptyString(value.savedAt) &&
    isValidIsoCalendarDate(value.savedDay) &&
    value.modality === "escrito" &&
    isValidIsoCalendarDate(value.dueDate) &&
    isNonEmptyString(value.scheduledAt) &&
    isValidIsoCalendarDate(value.scheduledDay) &&
    isReviewIntervalDays(value.intervalDays) &&
    isSupportLevelId(value.recommendedSupport) &&
    isReviewProgressionOutcome(value.progression) &&
    typeof value.reviewCount === "number" &&
    Number.isInteger(value.reviewCount) &&
    value.reviewCount >= 0 &&
    (value.lastReviewedAt === undefined ||
      isNonEmptyString(value.lastReviewedAt)) &&
    (value.lastPracticeDay === undefined ||
      isValidIsoCalendarDate(value.lastPracticeDay)) &&
    (value.lastMaxSupportSeen === undefined ||
      isSupportLevelId(value.lastMaxSupportSeen)) &&
    (value.lastAnswer === undefined ||
      (typeof value.lastAnswer === "string" &&
        value.lastAnswer.length <= MAX_DRAFT_LENGTH)) &&
    isStringArray(value.appliedSubmissionIds) &&
    value.appliedSubmissionIds.every((id) => id.length > 0)
  );
}

function isPracticeStep(value: unknown): value is PracticeStep {
  if (!isRecord(value) || typeof value.kind !== "string") {
    return false;
  }
  switch (value.kind) {
    case "hechos":
    case "pregunta":
      return (
        value.preferredSkill === undefined || isSkillSlug(value.preferredSkill)
      );
    case "intento":
      return (
        isSkillSlug(value.skill) &&
        isNonEmptyString(value.turnId) &&
        isPreparedQuestion(value.question) &&
        isSupportLevelId(value.currentSupport) &&
        isSupportLevelId(value.maxSupportSeen) &&
        typeof value.draft === "string"
      );
    case "revision":
      return (
        isSkillSlug(value.skill) &&
        isTurnKind(value.fromTurn) &&
        isPracticeAttempt(value.attempt) &&
        isStringArray(value.cycleAttemptIds) &&
        isStringArray(value.seenQuestionIds)
      );
    case "reintento":
    case "transferencia":
      return (
        isSkillSlug(value.skill) &&
        isNonEmptyString(value.turnId) &&
        isPreparedQuestion(value.question) &&
        isSupportLevelId(value.currentSupport) &&
        isSupportLevelId(value.maxSupportSeen) &&
        typeof value.draft === "string" &&
        isStringArray(value.cycleAttemptIds) &&
        isStringArray(value.seenQuestionIds)
      );
    case "proximo-repaso":
      return (
        isSkillSlug(value.completedSkill) &&
        isStringArray(value.cycleAttemptIds) &&
        isNextReviewItem(value.nextReview)
      );
    default:
      return false;
  }
}

function isValidNextReviewsMap(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) {
      continue;
    }
    if (!isSkillSlug(key) || !isNextReviewItem(item)) {
      return false;
    }
  }
  return true;
}

interface V1GuestPracticeState {
  readonly caseId: "daniela-rios";
  readonly personName: string;
  readonly personRole: string;
  readonly targetRole: string;
  readonly cvFileName: string;
  readonly cvExcerpt: string;
  readonly facts: readonly V1PracticeFact[];
  readonly ambiguousDecision: AmbiguousDecision;
  readonly factsVersion: number;
  readonly phrasesInvalidatedNotice: boolean;
  readonly step: PracticeStep;
  readonly attempts: readonly PracticeAttempt[];
  readonly nextReviews: Readonly<Partial<Record<string, NextReviewItem>>>;
  readonly processedSubmissionIds: readonly string[];
  readonly turnCounter: number;
}

function isV1GuestPracticeState(value: unknown): value is V1GuestPracticeState {
  if (!isRecord(value)) {
    return false;
  }

  if (
    value.caseId !== "daniela-rios" ||
    !isNonEmptyString(value.personName) ||
    typeof value.personRole !== "string" ||
    typeof value.targetRole !== "string" ||
    typeof value.cvFileName !== "string" ||
    typeof value.cvExcerpt !== "string" ||
    !Array.isArray(value.facts) ||
    !value.facts.every(isV1PracticeFact) ||
    !isAmbiguousDecision(value.ambiguousDecision) ||
    typeof value.factsVersion !== "number" ||
    !Number.isInteger(value.factsVersion) ||
    value.factsVersion < 1 ||
    typeof value.phrasesInvalidatedNotice !== "boolean" ||
    !isPracticeStep(value.step) ||
    !Array.isArray(value.attempts) ||
    !value.attempts.every(isPracticeAttempt) ||
    !isValidNextReviewsMap(value.nextReviews) ||
    !isStringArray(value.processedSubmissionIds) ||
    typeof value.turnCounter !== "number" ||
    !Number.isInteger(value.turnCounter) ||
    value.turnCounter < 0
  ) {
    return false;
  }

  if (
    value.ambiguousDecision === "pendiente" &&
    value.step.kind !== "hechos"
  ) {
    return false;
  }

  return true;
}

function migrateV1ToV2(v1: V1GuestPracticeState): GuestPracticeState {
  const migratedFacts: readonly PracticeFact[] = v1.facts.map((fact) => ({
    ...fact,
    sourcePage: 1,
    sourceExcerpt: fact.defaultText,
    attribution: fact.ambiguous ? v1.ambiguousDecision : undefined,
  }));

  return {
    caseId: "daniela-rios",
    sourceKind: "sample-pdf",
    personName: v1.personName,
    personRole: v1.personRole,
    targetRole: v1.targetRole,
    vacancyText: v1.targetRole,
    vacancyEditedByUser: v1.targetRole.trim() !== DANIELA_CASE.targetRole,
    cvFileName: v1.cvFileName,
    cvExcerpt: v1.cvExcerpt,
    cvPages: v1.cvExcerpt.length > 0 ? [{ pageNumber: 1, text: v1.cvExcerpt }] : [],
    cvTextChangedSinceProposal: false,
    omittedContacts: [],
    omittedShortFragments: [],
    overflowFacts: [],
    guidedAnswers: ["", "", ""],
    facts: migratedFacts,
    ambiguousDecision: v1.ambiguousDecision,
    factsVersion: v1.factsVersion,
    phrasesInvalidatedNotice: v1.phrasesInvalidatedNotice,
    step: v1.step,
    attempts: v1.attempts,
    // Un repaso sin su intento se conserva marcado: no es un dato corrupto.
    nextReviews: Object.fromEntries(
      Object.entries(v1.nextReviews).map(([skill, review]) => [
        skill,
        review === undefined ||
        v1.attempts.some((attempt) => attempt.id === review.lastAttemptId)
          ? review
          : { ...review, legacyWithoutAttempt: true },
      ]),
    ) as GuestPracticeState["nextReviews"],
    processedSubmissionIds: v1.processedSubmissionIds,
    agentFaults: [],
    turnCounter: v1.turnCounter,
  };
}

function isV2GuestPracticeState(value: unknown): value is GuestPracticeState {
  if (!isRecord(value)) {
    return false;
  }

  if (
    (value.caseId !== "daniela-rios" && value.caseId !== "custom") ||
    (value.scopes !== undefined &&
      (!isRecord(value.scopes) ||
        !Object.values(value.scopes).every(
          (scope) => typeof scope === "string",
        ))) ||
    !isPreparationSourceKind(value.sourceKind) ||
    typeof value.personName !== "string" ||
    typeof value.personRole !== "string" ||
    typeof value.targetRole !== "string" ||
    typeof value.vacancyText !== "string" ||
    (value.vacancyEditedByUser !== undefined &&
      typeof value.vacancyEditedByUser !== "boolean") ||
    typeof value.cvFileName !== "string" ||
    typeof value.cvExcerpt !== "string" ||
    !Array.isArray(value.cvPages) ||
    !value.cvPages.every(isCvPageText) ||
    (value.cvTextChangedSinceProposal !== undefined &&
      typeof value.cvTextChangedSinceProposal !== "boolean") ||
    (value.omittedContacts !== undefined &&
      (!Array.isArray(value.omittedContacts) ||
        !value.omittedContacts.every(isOmittedContactItem))) ||
    (value.omittedShortFragments !== undefined &&
      (!Array.isArray(value.omittedShortFragments) ||
        !value.omittedShortFragments.every(isOmittedContactItem))) ||
    (value.overflowFacts !== undefined &&
      (!Array.isArray(value.overflowFacts) ||
        !value.overflowFacts.every(isV2PracticeFact))) ||
    !isGuidedAnswersTuple(value.guidedAnswers) ||
    !Array.isArray(value.facts) ||
    !value.facts.every(isV2PracticeFact) ||
    !isAmbiguousDecision(value.ambiguousDecision) ||
    typeof value.factsVersion !== "number" ||
    !Number.isInteger(value.factsVersion) ||
    value.factsVersion < 1 ||
    typeof value.phrasesInvalidatedNotice !== "boolean" ||
    !isPracticeStep(value.step) ||
    !Array.isArray(value.attempts) ||
    !value.attempts.every(isPracticeAttempt) ||
    !isValidNextReviewsMap(value.nextReviews) ||
    (value.agentFaults !== undefined &&
      (!Array.isArray(value.agentFaults) ||
        value.agentFaults.length > MAX_SAVED_AGENT_FAULTS ||
        !value.agentFaults.every(isSavedAgentFault))) ||
    !isStringArray(value.processedSubmissionIds) ||
    typeof value.turnCounter !== "number" ||
    !Number.isInteger(value.turnCounter) ||
    value.turnCounter < 0
  ) {
    return false;
  }

  if (
    value.caseId === "daniela-rios" &&
    value.ambiguousDecision === "pendiente" &&
    value.step.kind !== "hechos"
  ) {
    return false;
  }

  return true;
}

/** Compara datos guardados sin depender del orden de las claves. */
function isSameData(a: unknown, b: unknown): boolean {
  if (!isRecord(a) || !isRecord(b)) {
    return Array.isArray(a) && Array.isArray(b)
      ? a.length === b.length && a.every((item, i) => isSameData(item, b[i]))
      : a === b;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => isSameData(a[key], b[key]))
  );
}

/**
 * Las versiones anteriores podían guardar un repaso cuyo intento no existe. Se
 * descarta ese repaso y se conserva todo lo demás.
 */
function dropOrphanReviews(state: GuestPracticeState): GuestPracticeState {
  const isOrphan = (review: NextReviewItem) =>
    review.legacyWithoutAttempt !== true &&
    !state.attempts.some((attempt) => attempt.id === review.lastAttemptId);
  const entries = Object.entries(state.nextReviews);
  const { step } = state;
  const stepOrphan =
    step.kind === "proximo-repaso" && isOrphan(step.nextReview);
  if (
    !stepOrphan &&
    !entries.some(([, review]) => review !== undefined && isOrphan(review))
  ) {
    return state;
  }

  const nextReviews: Partial<Record<SkillSlug, NextReviewItem>> =
    Object.fromEntries(
      entries.filter(([, review]) => review && !isOrphan(review)),
    );
  if (stepOrphan) {
    return { ...state, nextReviews, step: { kind: "hechos" } };
  }
  // Si la pantalla de resultado conserva el repaso bueno, se repone desde ella.
  if (
    step.kind === "proximo-repaso" &&
    state.nextReviews[step.completedSkill] !== undefined
  ) {
    nextReviews[step.completedSkill] = step.nextReview;
  }
  return { ...state, nextReviews };
}

/**
 * La forma puede ser válida y aun así contradecirse: paso, pregunta y habilidad
 * que no cuadran, o referencias a hechos e intentos que no existen.
 */
function findStateIncoherence(state: GuestPracticeState): string | null {
  const factVersions = new Map(
    state.facts.map((fact) => [fact.id, fact.version]),
  );
  const attempts = new Map(
    state.attempts.map((attempt) => [attempt.id, attempt]),
  );

  const pages = state.cvPages.map((page) => page.pageNumber);
  // Los datos guardados antes de los excedentes no los traen.
  const everyFact = [...state.facts, ...(state.overflowFacts ?? [])];
  const agentFaults = state.agentFaults ?? [];
  if (
    new Set(everyFact.map((fact) => fact.id)).size !==
      (state.overflowFacts?.length ?? 0) + state.facts.length ||
    attempts.size !== state.attempts.length ||
    new Set(pages).size !== pages.length ||
    new Set(agentFaults.map((fault) => fault.id)).size !== agentFaults.length
  ) {
    return "duplicated_identifier";
  }
  for (const fault of agentFaults) {
    if (
      new Set(fault.appliedSubmissionIds).size !==
        fault.appliedSubmissionIds.length ||
      fault.appliedSubmissionIds.length > fault.reviewCount
    ) {
      return "incoherent_agent_fault";
    }
  }
  // Nada puede venir de una versión de los hechos que aún no existe.
  if (
    [...state.attempts, ...Object.values(state.nextReviews)].some(
      (item) => item !== undefined && item.factsVersion > state.factsVersion,
    )
  ) {
    return "future_facts_version";
  }

  const cycleMatches = (
    ids: readonly string[],
    skill: SkillSlug,
    requiredTurns: readonly TurnKind[],
  ) =>
    ids.every((id) => attempts.get(id)?.skill === skill) &&
    requiredTurns.every((turn) =>
      ids.some((id) => attempts.get(id)?.turnKind === turn),
    );

  for (const [skill, review] of Object.entries(state.nextReviews)) {
    if (review === undefined) {
      continue;
    }
    const last = attempts.get(review.lastAttemptId);
    if (
      review.skill !== skill ||
      (last !== undefined && last.skill !== review.skill)
    ) {
      return "incoherent_next_review";
    }
    if (review.appliedAttemptIds !== undefined) {
      const uniqueApplied = new Set(review.appliedAttemptIds);
      if (uniqueApplied.size !== review.appliedAttemptIds.length) {
        return "incoherent_next_review";
      }
      if (
        review.legacyWithoutAttempt !== true &&
        (!uniqueApplied.has(review.lastAttemptId) ||
          review.appliedAttemptIds.some(
            (id) => attempts.get(id)?.skill !== review.skill,
          ))
      ) {
        return "incoherent_next_review";
      }
    }
  }

  const { step } = state;
  switch (step.kind) {
    case "hechos":
    case "pregunta":
      return null;
    case "intento":
    case "reintento":
    case "transferencia": {
      const { question } = step;
      if (
        question.skill !== step.skill ||
        question.turnKind !== step.kind ||
        question.factsVersion > state.factsVersion
      ) {
        return "question_does_not_match_step";
      }
      if (
        question.sourceFactVersions.some(
          (ref) => factVersions.get(ref.factId) !== ref.version,
        )
      ) {
        return "missing_fact";
      }
      if (
        step.kind !== "intento" &&
        !cycleMatches(
          step.cycleAttemptIds,
          step.skill,
          step.kind === "reintento" ? ["intento"] : ["intento", "reintento"],
        )
      ) {
        return "incoherent_cycle";
      }
      return null;
    }
    case "revision":
      return step.attempt.skill === step.skill &&
        step.attempt.turnKind === step.fromTurn &&
        step.cycleAttemptIds.includes(step.attempt.id) &&
        isSameData(attempts.get(step.attempt.id), step.attempt) &&
        cycleMatches(step.cycleAttemptIds, step.skill, [])
        ? null
        : "incoherent_review";
    case "proximo-repaso":
      return step.nextReview.skill === step.completedSkill &&
        attempts.get(step.nextReview.lastAttemptId)?.skill ===
          step.completedSkill &&
        step.cycleAttemptIds.includes(step.nextReview.lastAttemptId) &&
        isSameData(state.nextReviews[step.completedSkill], step.nextReview) &&
        cycleMatches(step.cycleAttemptIds, step.completedSkill, [])
        ? null
        : "incoherent_outcome";
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

export function checkStorageAvailability(storage: StorageLike | null): boolean {
  if (storage === null) {
    return false;
  }
  try {
    storage.setItem(STORAGE_PROBE_KEY, "1");
    storage.removeItem(STORAGE_PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function serializeGuestState(state: GuestPracticeState): string {
  const envelope: PersistedGuestEnvelope = {
    schemaVersion: GUEST_SCHEMA_VERSION,
    state,
  };
  return JSON.stringify(envelope);
}

export function deserializeGuestState(raw: string | null): DeserializeResult {
  if (raw === null || raw.trim().length === 0) {
    return {
      status: "empty",
      state: createEmptyGuestState(),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: "corrupt",
      reason: "invalid_json",
      state: createEmptyGuestState(),
    };
  }

  if (!isRecord(parsed)) {
    return {
      status: "corrupt",
      reason: "invalid_envelope",
      state: createEmptyGuestState(),
    };
  }

  if (typeof parsed.schemaVersion !== "number") {
    return {
      status: "corrupt",
      reason: "missing_schema_version",
      state: createEmptyGuestState(),
    };
  }

  if (parsed.schemaVersion === LEGACY_V1_SCHEMA_VERSION) {
    if (!isV1GuestPracticeState(parsed.state)) {
      return {
        status: "corrupt",
        reason: "invalid_v1_state_shape",
        state: createEmptyGuestState(),
      };
    }
    const migrated = dropOrphanReviews(migrateV1ToV2(parsed.state));
    const incoherence = findStateIncoherence(migrated);
    if (incoherence !== null) {
      return {
        status: "corrupt",
        reason: incoherence,
        state: createEmptyGuestState(),
      };
    }
    return { status: "ok", migratedFromVersion: 1, state: migrated };
  }

  if (parsed.schemaVersion !== GUEST_SCHEMA_VERSION) {
    return {
      status: "incompatible_version",
      foundVersion: parsed.schemaVersion,
      state: createEmptyGuestState(),
    };
  }

  if (!isV2GuestPracticeState(parsed.state)) {
    return {
      status: "corrupt",
      reason: "invalid_state_shape",
      state: createEmptyGuestState(),
    };
  }

  const repaired = dropOrphanReviews(parsed.state);
  const incoherence = findStateIncoherence(repaired);
  if (incoherence !== null) {
    return {
      status: "corrupt",
      reason: incoherence,
      state: createEmptyGuestState(),
    };
  }

  const inferredVacancyEdited =
    parsed.state.vacancyEditedByUser ??
    (parsed.state.caseId === "custom"
      ? parsed.state.vacancyText.trim().length > 0
      : parsed.state.vacancyText.trim() !== DANIELA_CASE.targetRole);

  return {
    status: "ok",
    state: {
      ...repaired,
      vacancyEditedByUser: inferredVacancyEdited,
      cvTextChangedSinceProposal:
        parsed.state.cvTextChangedSinceProposal ?? false,
      omittedContacts: parsed.state.omittedContacts ?? [],
      omittedShortFragments: parsed.state.omittedShortFragments ?? [],
      overflowFacts: parsed.state.overflowFacts ?? [],
      agentFaults: parsed.state.agentFaults ?? [],
    },
  };
}

export function loadGuestState(storage: StorageLike | null): DeserializeResult {
  if (storage === null) {
    return {
      status: "empty",
      state: createEmptyGuestState(),
    };
  }

  try {
    return deserializeGuestState(storage.getItem(GUEST_STORAGE_KEY));
  } catch {
    return {
      status: "corrupt",
      reason: "storage_read_error",
      state: createEmptyGuestState(),
    };
  }
}

export function saveGuestState(
  storage: StorageLike | null,
  state: GuestPracticeState,
): boolean {
  if (storage === null) {
    return false;
  }

  try {
    storage.setItem(GUEST_STORAGE_KEY, serializeGuestState(state));
    return true;
  } catch {
    return false;
  }
}

export function clearGuestState(storage: StorageLike | null): boolean {
  if (storage === null) {
    return false;
  }

  try {
    storage.removeItem(GUEST_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
