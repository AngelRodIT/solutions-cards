import { isSkillSlug } from "../skills.ts";
import { createInitialGuestState } from "./sample-case.ts";
import { isValidIsoCalendarDate } from "./schedule.ts";
import { isSupportLevelId } from "./support.ts";
import type {
  AmbiguousDecision,
  AttemptReview,
  GuestPracticeState,
  NextReviewItem,
  PracticeAttempt,
  PracticeFact,
  PracticeStep,
  PreparedQuestion,
  TurnKind,
} from "./types.ts";

export const GUEST_STORAGE_KEY = "solutions-cards.guest-session";
export const GUEST_SCHEMA_VERSION = 1 as const;
const STORAGE_PROBE_KEY = "solutions-cards.__storage_probe__";

export interface StorageLike {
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
  | { readonly status: "ok"; readonly state: GuestPracticeState }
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

function isTurnKind(value: unknown): value is TurnKind {
  return (
    value === "intento" || value === "reintento" || value === "transferencia"
  );
}

function isPracticeFact(value: unknown): value is PracticeFact {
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
    Number.isInteger(value.factsVersion)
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

function isGuestPracticeState(value: unknown): value is GuestPracticeState {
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
    !value.facts.every(isPracticeFact) ||
    !isAmbiguousDecision(value.ambiguousDecision) ||
    typeof value.factsVersion !== "number" ||
    !Number.isInteger(value.factsVersion) ||
    value.factsVersion < 1 ||
    typeof value.phrasesInvalidatedNotice !== "boolean" ||
    !isPracticeStep(value.step) ||
    !Array.isArray(value.attempts) ||
    !value.attempts.every(isPracticeAttempt) ||
    !isRecord(value.nextReviews) ||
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

  for (const [key, item] of Object.entries(value.nextReviews)) {
    if (item === undefined) {
      continue;
    }
    if (!isSkillSlug(key) || !isNextReviewItem(item)) {
      return false;
    }
  }

  return true;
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
      state: createInitialGuestState(),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: "corrupt",
      reason: "invalid_json",
      state: createInitialGuestState(),
    };
  }

  if (!isRecord(parsed)) {
    return {
      status: "corrupt",
      reason: "invalid_envelope",
      state: createInitialGuestState(),
    };
  }

  if (typeof parsed.schemaVersion !== "number") {
    return {
      status: "corrupt",
      reason: "missing_schema_version",
      state: createInitialGuestState(),
    };
  }

  if (parsed.schemaVersion !== GUEST_SCHEMA_VERSION) {
    return {
      status: "incompatible_version",
      foundVersion: parsed.schemaVersion,
      state: createInitialGuestState(),
    };
  }

  if (!isGuestPracticeState(parsed.state)) {
    return {
      status: "corrupt",
      reason: "invalid_state_shape",
      state: createInitialGuestState(),
    };
  }

  return {
    status: "ok",
    state: parsed.state,
  };
}

export function loadGuestState(storage: StorageLike | null): DeserializeResult {
  if (storage === null) {
    return {
      status: "empty",
      state: createInitialGuestState(),
    };
  }

  try {
    return deserializeGuestState(storage.getItem(GUEST_STORAGE_KEY));
  } catch {
    return {
      status: "corrupt",
      reason: "storage_read_error",
      state: createInitialGuestState(),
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
