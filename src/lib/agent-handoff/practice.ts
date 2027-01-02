import type { SupportLevelId } from "../skills.ts";
import { comparisonKey, foldAccents } from "./text.ts";
import type { AgentFault, FaultType, SummaryOrigin } from "./types.ts";

const AGENT_FAULT_ID_RE = /^agente-[0-9a-f]{16}$/;

const ENGLISH_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "to",
  "of",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "from",
  "as",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "am",
  "i",
  "me",
  "my",
  "we",
  "us",
  "our",
  "you",
  "your",
  "he",
  "she",
  "it",
  "its",
  "they",
  "them",
  "their",
  "this",
  "that",
  "these",
  "those",
  "and",
  "or",
  "so",
  "but",
  "if",
  "than",
  "then",
  "there",
  "here",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
]);

export const AGENT_FAULT_TYPE_LABEL: Readonly<Record<FaultType, string>> = {
  gramatica: "Gramática · según tu agente",
  vocabulario: "Vocabulario · según tu agente",
  claridad: "Claridad · según tu agente",
  pronunciacion: "Pronunciación · según tu agente",
};

export function isAgentFaultId(value: unknown): value is string {
  return typeof value === "string" && AGENT_FAULT_ID_RE.test(value);
}

export function isFaultType(value: unknown): value is FaultType {
  return (
    value === "gramatica" ||
    value === "vocabulario" ||
    value === "claridad" ||
    value === "pronunciacion"
  );
}

export function isSummaryOrigin(value: unknown): value is SummaryOrigin {
  return value === "pegado" || value === "ejemplo";
}

function cleanToken(raw: string): string {
  return raw.replace(/^[.,;:!?()"'‘’“”«»[\]{}]+|[.,;:!?()"'‘’“”«»[\]{}]+$/g, "");
}

function maskSingleWord(word: string): string {
  const chars = [...word];
  if (chars.length <= 1) {
    return "1 letra";
  }
  if (chars.length >= 4) {
    return `${chars[0]}…${chars.at(-1)} (${chars.length} letras)`;
  }
  return `${chars[0]}… (${chars.length} letras)`;
}

/**
 * Extrae pistas reducidas para el nivel «Palabras clave» a partir de `better`.
 * Nunca revela la frase completa cuando hay varias palabras y siempre devuelve
 * al menos una pista útil si `better` tiene contenido.
 */
export function extractFaultKeywords(better: string): readonly string[] {
  const tokens = better
    .trim()
    .split(/\s+/)
    .map(cleanToken)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return [];
  }
  if (tokens.length === 1) {
    return [maskSingleWord(tokens[0]!)];
  }
  if (tokens.length === 2) {
    return [tokens[0]!, maskSingleWord(tokens[1]!)];
  }

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (ENGLISH_STOP_WORDS.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    keywords.push(token);
    if (keywords.length === 6) {
      break;
    }
  }

  if (keywords.length === 0) {
    return tokens.filter((_, index) => index % 2 === 0).slice(0, 6);
  }
  const reduced =
    keywords.length === tokens.length
      ? keywords.slice(0, Math.max(1, tokens.length - 1))
      : keywords;
  if (textContainsCorrection(reduced.join(" "), better)) {
    return reduced.length > 1
      ? reduced.slice(0, reduced.length - 1)
      : [maskSingleWord(reduced[0]!)];
  }
  return reduced;
}

export type AgentAnswerComparison =
  | "matches_better"
  | "matches_said"
  | "different";

/**
 * Compara la respuesta escrita contra la sugerencia del agente.
 * No otorga notas ni puntuaciones: solo ayuda a notar coincidencias o diferencias.
 */
export function compareAgentFaultAnswer(
  answer: string,
  fault: Pick<AgentFault, "said" | "better">,
): AgentAnswerComparison {
  const answerKey = comparisonKey(answer);
  const betterKey = comparisonKey(fault.better);
  if (answerKey.length > 0 && answerKey === betterKey) {
    return "matches_better";
  }
  const saidKey = comparisonKey(fault.said);
  if (
    answerKey.length > 0 &&
    saidKey !== betterKey &&
    answerKey === saidKey
  ) {
    return "matches_said";
  }
  return "different";
}

function normalizedCorrectionWords(value: string): readonly string[] {
  return foldAccents(value)
    .replace(/[\u2010-\u2015\u2212-]/g, " ")
    .replace(/[.,;:"'‘’“”«»()[\]{}…¿?¡`*_|!?]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " $& ")
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/**
 * True si `candidate` contiene todas las palabras normalizadas de `better` en
 * el mismo orden (secuencia contenida o diferencia solo por palabras quitadas:
 * muletillas, repeticiones, mayúsculas o puntuación).
 */
export function textContainsCorrection(
  candidate: string,
  better: string,
): boolean {
  const needle = normalizedCorrectionWords(better);
  if (needle.length === 0) {
    return false;
  }
  const haystack = normalizedCorrectionWords(candidate);
  let matched = 0;
  for (const word of haystack) {
    if (word === needle[matched]) {
      matched += 1;
      if (matched === needle.length) {
        return true;
      }
    }
  }
  return false;
}

export interface AgentPracticeVisibility {
  /** Muestra «DIJE» solo si no contiene la corrección (salvo con frase completa o tras enviar). */
  readonly showSaid: boolean;
  /** Oculta el motivo en «sin-pistas» antes de enviar; si contiene la corrección, solo con frase completa. */
  readonly showReason: boolean;
  /** Oculta «FALTÓ» en «sin-pistas» antes de enviar; si contiene la corrección, solo con frase completa. */
  readonly showMissed: boolean;
  readonly showKeywords: boolean;
  readonly showBetter: boolean;
}

/**
 * Define qué piezas de un fallo del agente son visibles según el nivel de apoyo
 * abierto y si ya se envió la respuesta. Con «sin-pistas» antes de responder no
 * muestra nada que revele la corrección.
 */
export function getAgentPracticeVisibility(
  fault: Pick<AgentFault, "said" | "better"> & {
    readonly reason?: string;
    readonly missed?: string;
  },
  currentSupport: SupportLevelId,
  submitted: boolean,
): AgentPracticeVisibility {
  const sameSaidAndBetter =
    comparisonKey(fault.said) === comparisonKey(fault.better);
  const saidRevealsBetter = textContainsCorrection(fault.said, fault.better);
  const reasonRevealsBetter =
    fault.reason !== undefined &&
    textContainsCorrection(fault.reason, fault.better);
  const missedRevealsBetter =
    fault.missed !== undefined &&
    textContainsCorrection(fault.missed, fault.better);

  const supportOpen = currentSupport !== "sin-pistas";
  const fullOpen = submitted || currentSupport === "frase-completa";

  return {
    showSaid: !sameSaidAndBetter && (!saidRevealsBetter || fullOpen),
    showReason: fullOpen || (supportOpen && !reasonRevealsBetter),
    showMissed:
      Boolean(fault.missed) &&
      (fullOpen || (supportOpen && !missedRevealsBetter)),
    showKeywords: !submitted && currentSupport === "palabras-clave",
    showBetter: fullOpen,
  };
}
