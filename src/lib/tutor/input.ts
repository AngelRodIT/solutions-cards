import { isSkillSlug, type SupportLevelId } from "../skills.ts";
import {
  FACT_ID_PATTERN,
  TUTOR_IDEMPOTENCY_KEY_PATTERN,
  TUTOR_LIMITS,
} from "./limits.ts";
import type { FactAttribution, TutorConfirmedFact, TutorReviewInput } from "./types.ts";

const SUPPORT_LEVELS = new Set<string>(["frase-completa", "palabras-clave", "sin-pistas"]);
const ATTRIBUTION_VALUES = new Set<string>(["yo", "equipo"]);
const ALLOWED_REVIEW_KEYS = new Set<string>([
  "skill",
  "question",
  "confirmedFacts",
  "answerText",
  "supportUsed",
]);
const ALLOWED_API_KEYS = new Set<string>([
  ...ALLOWED_REVIEW_KEYS,
  "idempotencyKey",
]);
const ALLOWED_FACT_KEYS = new Set<string>(["id", "text", "attribution"]);
const DISALLOWED_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(obj).every((key) => allowed.has(key));
}

function parseCleanString(
  value: unknown,
  minChars: number,
  maxChars: number,
): string | null {
  if (typeof value !== "string") return null;
  if (DISALLOWED_CONTROL_CHARS.test(value)) return null;
  const trimmed = value.trim();
  if (trimmed.length < minChars || trimmed.length > maxChars) return null;
  return trimmed;
}

function parseConfirmedFact(raw: unknown): TutorConfirmedFact | null {
  if (!isPlainObject(raw) || !hasOnlyAllowedKeys(raw, ALLOWED_FACT_KEYS)) return null;
  if (typeof raw.id !== "string" || !FACT_ID_PATTERN.test(raw.id)) return null;
  const text = parseCleanString(raw.text, TUTOR_LIMITS.minFactTextChars, TUTOR_LIMITS.maxFactTextChars);
  if (text === null) return null;
  if (typeof raw.attribution !== "string" || !ATTRIBUTION_VALUES.has(raw.attribution)) return null;
  return Object.freeze({
    id: raw.id,
    text,
    attribution: raw.attribution as FactAttribution,
  });
}

export function parseTutorReviewInput(raw: unknown): ParseResult<TutorReviewInput> {
  if (!isPlainObject(raw)) return { ok: false, reason: "invalid_payload" };
  if (!hasOnlyAllowedKeys(raw, ALLOWED_REVIEW_KEYS)) return { ok: false, reason: "unexpected_fields" };

  if (!isSkillSlug(raw.skill)) return { ok: false, reason: "invalid_skill" };

  const question = parseCleanString(
    raw.question,
    TUTOR_LIMITS.minQuestionChars,
    TUTOR_LIMITS.maxQuestionChars,
  );
  if (question === null) return { ok: false, reason: "invalid_question" };

  if (
    !Array.isArray(raw.confirmedFacts) ||
    raw.confirmedFacts.length < TUTOR_LIMITS.minConfirmedFacts ||
    raw.confirmedFacts.length > TUTOR_LIMITS.maxConfirmedFacts
  ) {
    return { ok: false, reason: "invalid_confirmed_facts" };
  }

  const confirmedFacts: TutorConfirmedFact[] = [];
  const seenIds = new Set<string>();
  for (const item of raw.confirmedFacts) {
    const parsed = parseConfirmedFact(item);
    if (parsed === null || seenIds.has(parsed.id)) {
      return { ok: false, reason: "invalid_confirmed_facts" };
    }
    seenIds.add(parsed.id);
    confirmedFacts.push(parsed);
  }

  const answerText = parseCleanString(
    raw.answerText,
    TUTOR_LIMITS.minAnswerChars,
    TUTOR_LIMITS.maxAnswerChars,
  );
  if (answerText === null) return { ok: false, reason: "invalid_answer_text" };

  let supportUsed: SupportLevelId | undefined;
  if (raw.supportUsed !== undefined) {
    if (typeof raw.supportUsed !== "string" || !SUPPORT_LEVELS.has(raw.supportUsed)) {
      return { ok: false, reason: "invalid_support_used" };
    }
    supportUsed = raw.supportUsed as SupportLevelId;
  }

  return {
    ok: true,
    value: Object.freeze({
      skill: raw.skill,
      question,
      confirmedFacts: Object.freeze(confirmedFacts),
      answerText,
      ...(supportUsed !== undefined ? { supportUsed } : {}),
    }),
  };
}

export interface ParsedTutorApiBody {
  readonly input: TutorReviewInput;
  readonly idempotencyKey: string;
}

export function parseTutorApiBody(
  raw: unknown,
  headerIdempotencyKey?: string | null,
): ParseResult<ParsedTutorApiBody> {
  if (!isPlainObject(raw)) return { ok: false, reason: "invalid_payload" };
  if (!hasOnlyAllowedKeys(raw, ALLOWED_API_KEYS)) return { ok: false, reason: "unexpected_fields" };

  const bodyKey = raw.idempotencyKey;
  const trimmedHeader = typeof headerIdempotencyKey === "string" ? headerIdempotencyKey.trim() : undefined;
  const headerKey = trimmedHeader && trimmedHeader.length > 0 ? trimmedHeader : undefined;

  if (bodyKey !== undefined && typeof bodyKey !== "string") {
    return { ok: false, reason: "invalid_idempotency_key" };
  }
  const normalizedBodyKey = typeof bodyKey === "string" ? bodyKey.trim() : undefined;
  if (normalizedBodyKey && headerKey && normalizedBodyKey !== headerKey) {
    return { ok: false, reason: "conflicting_idempotency_key" };
  }

  const idempotencyKey = normalizedBodyKey || headerKey;
  if (!idempotencyKey || !TUTOR_IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return { ok: false, reason: "invalid_idempotency_key" };
  }

  const reviewPayload: Record<string, unknown> = {};
  for (const key of ALLOWED_REVIEW_KEYS) {
    if (key in raw) {
      reviewPayload[key] = raw[key];
    }
  }
  const parsedInput = parseTutorReviewInput(reviewPayload);
  if (!parsedInput.ok) return parsedInput;

  return {
    ok: true,
    value: Object.freeze({
      input: parsedInput.value,
      idempotencyKey,
    }),
  };
}
