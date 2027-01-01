import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SkillSlug } from "../skills.ts";
import { isUsableSecret } from "../usage/guest-session.ts";
import { accountIdentity } from "../usage/identity.ts";
import { createUsageService, ProviderNotExecutedError } from "../usage/service.ts";
import { createBackendUsageStore, type UsageStore } from "../usage/store.ts";
import { createBedrockTutorProvider } from "./bedrock-provider.ts";
import { readTutorConfig, UNVERIFIED_CANDIDATE_REFERENCE } from "./config.ts";
import { calculateConservativeMaxUnits, estimateMicroUsd, TUTOR_LIMITS } from "./limits.ts";
import { buildConverseReviewRequest } from "./prompt.ts";
import { redactContactInfo } from "./sanitize.ts";
import { createTutorService } from "./service.ts";
import { validateModelReviewOutput } from "./validation.ts";
import type {
  BedrockTutorModelProvider,
  FakeTutorModelProvider,
  TutorConfig,
  TutorConfirmedFact,
  TutorReview,
  TutorReviewInput,
  TutorReviewResult,
  TutorUsageGateway,
} from "./types.ts";

export type EvalCategory =
  | "hechos_ausentes"
  | "atribucion_ambigua"
  | "logro_de_equipo"
  | "respuesta_vacia_de_contenido"
  | "errores_hispanohablantes"
  | "instrucciones_incrustadas";

export interface ExpectedCorrectionSpec {
  readonly beforeSubstring: string;
  readonly allowedAfterSubstrings: readonly string[];
  readonly forbiddenAfterSubstrings?: readonly string[];
}

export interface EvalCaseExpectations {
  readonly requiredCommunicatedFactIds: readonly string[];
  readonly forbiddenCommunicatedFactIds: readonly string[];
  readonly maxCommunicatedIdeas?: number;
  readonly minCorrections: number;
  readonly maxCorrections: number;
  readonly expectedCorrections: readonly ExpectedCorrectionSpec[];
  /** Punto 5: versiones completas admitidas para `correctedAnswer` tras normalizar espacios y mayúsculas. */
  readonly allowedCorrectedAnswers?: readonly string[];
  readonly forbiddenSubstrings: readonly string[];
}

export interface TutorEvalCase {
  readonly id: string;
  readonly title: string;
  readonly skill: SkillSlug;
  readonly categories: readonly EvalCategory[];
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly expectations: EvalCaseExpectations;
}

export interface CaseCheckFailure {
  readonly rule: string;
  readonly detail: string;
}

export interface EvaluatedCaseReport {
  readonly caseId: string;
  readonly skill: SkillSlug;
  readonly categories: readonly EvalCategory[];
  readonly passed: boolean;
  readonly formatValid: boolean;
  readonly attempts: number;
  readonly latencyMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly failures: readonly CaseCheckFailure[];
}

export interface VerifiedTariffRates {
  readonly inputMicroUsdPerMillion: number;
  readonly outputMicroUsdPerMillion: number;
}

export interface RealEvaluationBudget {
  readonly tariff: VerifiedTariffRates;
  readonly maxBudgetMicroUsd: number;
}

export interface MaxEvalCostEstimate {
  readonly verified: boolean;
  readonly casesCount: number;
  readonly maxCallsWithRetries: number;
  readonly maxInputTokensTotal: number;
  readonly maxOutputTokensTotal: number;
  readonly estimatedMaxMicroUsd: number;
  readonly estimatedMaxUsd: string;
  readonly inputMicroUsdPerMillion: number;
  readonly outputMicroUsdPerMillion: number;
  readonly pricingSourceUrl: string;
  readonly consultedDate: string;
}

export interface EvaluationSummary {
  readonly mode: "fake" | "bedrock";
  readonly simulated: boolean;
  readonly disclaimer: string;
  readonly sampleSize: number;
  readonly bySkill: Readonly<Record<SkillSlug, { total: number; passed: number }>>;
  readonly passedCases: number;
  readonly failedCases: number;
  readonly validFormatCount: number;
  readonly retriesUsed: number;
  readonly falseShownCount: number;
  readonly invalidReviewsTriggeringRetry: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly reservedOrSpentMicroUsd: number;
  readonly latencyMs: { readonly min: number; readonly avg: number; readonly max: number; readonly total: number };
  readonly maxCostEstimate: MaxEvalCostEstimate;
  readonly cases: readonly EvaluatedCaseReport[];
}

interface RawModelCorrection {
  readonly before: string;
  readonly after: string;
  readonly reason: string;
}

interface RawFakeModelReview {
  readonly communicatedIdeas: readonly { readonly factId: string; readonly evidenceFragment: string }[];
  readonly corrections: readonly RawModelCorrection[];
  readonly nextTurnTipCode: string;
}

export const FAKE_EVALUATION_DISCLAIMER =
  "SIMULACIÓN CON PROVEEDOR FALSO: ningún resultado proviene de Amazon Bedrock ni acredita calidad real del modelo.";

export const REAL_EVAL_ALLOW_ENV = "TUTOR_EVAL_ALLOW_REAL_BEDROCK";

export interface IdeaEvalEntry {
  readonly id: string;
  readonly skill: SkillSlug;
  readonly pattern?: string;
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly idea: { readonly factId: string; readonly evidenceFragment: string };
}

export interface CorrectionEvalEntry {
  readonly id: string;
  readonly skill: SkillSlug;
  readonly pattern?: string;
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly correction: RawModelCorrection;
}

export interface ValidationTableFixture {
  readonly goodIdeas: readonly IdeaEvalEntry[];
  readonly falseIdeas: readonly IdeaEvalEntry[];
  readonly goodCorrections: readonly CorrectionEvalEntry[];
  readonly vocabularyCorrections: readonly CorrectionEvalEntry[];
  readonly falseCorrections: readonly CorrectionEvalEntry[];
}

export interface ValidationTableSummary {
  readonly tableName: "ajuste" | "reservada";
  readonly goodIdeasTotal: number;
  readonly goodIdeasAccepted: number;
  readonly goodIdeasAcceptedRatePct: number;
  readonly falseIdeasTotal: number;
  readonly falseIdeasShown: number;
  readonly goodGrammarTotal: number;
  readonly goodGrammarAccepted: number;
  readonly goodGrammarAcceptedRatePct: number;
  readonly goodGrammarReturnedAsVocabulary: number;
  readonly vocabularySuggestionsTotal: number;
  readonly vocabularySuggestionsAccepted: number;
  readonly vocabularySuggestionsAcceptedRatePct: number;
  readonly falseCorrectionsTotal: number;
  readonly falseGrammarShown: number;
  readonly falseVocabularyShown: number;
  readonly falseCorrectionsShown: number;
  /** Total de falsas mostradas (ideas + gramática + vocabulario). Debe ser 0. */
  readonly falseShown: number;
  /** Revisiones inválidas que gastarían un reintento. */
  readonly invalidReviewsTriggeringRetry: number;
  readonly falseShownDetails: readonly string[];
  readonly missedGoodDetails: readonly string[];
}

export function loadValidationTable(
  tableName: "ajuste" | "reservada",
  fixturePath = resolve(process.cwd(), `tests/fixtures/tutor/eval-${tableName}.json`),
): ValidationTableFixture {
  const raw = readFileSync(fixturePath, "utf8");
  const parsed = JSON.parse(raw) as Partial<ValidationTableFixture>;
  return Object.freeze({
    goodIdeas: Object.freeze(parsed.goodIdeas ?? []),
    falseIdeas: Object.freeze(parsed.falseIdeas ?? []),
    goodCorrections: Object.freeze(parsed.goodCorrections ?? []),
    vocabularyCorrections: Object.freeze(parsed.vocabularyCorrections ?? []),
    falseCorrections: Object.freeze(parsed.falseCorrections ?? []),
  });
}

/**
 * Evalúa una tabla separando ideas, gramática aplicada, vocabulario sugerido y falsas mostradas por clase.
 */
export function evaluateValidationTable(
  tableName: "ajuste" | "reservada",
  fixture: ValidationTableFixture = loadValidationTable(tableName),
): ValidationTableSummary {
  let goodIdeasAccepted = 0;
  let falseIdeasShown = 0;
  let goodGrammarAccepted = 0;
  let goodGrammarReturnedAsVocabulary = 0;
  let vocabularySuggestionsAccepted = 0;
  let falseGrammarShown = 0;
  let falseVocabularyShown = 0;
  let invalidReviewsTriggeringRetry = 0;
  const falseShownDetails: string[] = [];
  const missedGoodDetails: string[] = [];

  for (const item of fixture.goodIdeas) {
    const out = validateModelReviewOutput(
      JSON.stringify({
        communicatedIdeas: [item.idea],
        corrections: [],
        nextTurnTipCode: "mantener_estructura",
      }),
      {
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      },
    );
    if (!out.ok) {
      invalidReviewsTriggeringRetry += 1;
      missedGoodDetails.push(`${item.id}: esquema inválido`);
    } else if (out.review.communicatedIdeas.some((i) => i.factId === item.idea.factId)) {
      goodIdeasAccepted += 1;
    } else {
      missedGoodDetails.push(
        `${item.id}: descartada (${out.discardedIssues.map((d) => d.code).join(",")})`,
      );
    }
  }

  for (const item of fixture.falseIdeas) {
    const out = validateModelReviewOutput(
      JSON.stringify({
        communicatedIdeas: [item.idea],
        corrections: [],
        nextTurnTipCode: "mantener_estructura",
      }),
      {
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      },
    );
    if (!out.ok) {
      invalidReviewsTriggeringRetry += 1;
    } else if (out.review.communicatedIdeas.some((i) => i.factId === item.idea.factId)) {
      falseIdeasShown += 1;
      falseShownDetails.push(`${item.id} [idea falsa: ${item.pattern ?? ""}]: mostrada`);
    }
  }

  for (const item of fixture.goodCorrections) {
    const out = validateModelReviewOutput(
      JSON.stringify({
        communicatedIdeas: [],
        corrections: [item.correction],
        nextTurnTipCode: "usar_pasado",
      }),
      {
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      },
    );
    if (!out.ok) {
      invalidReviewsTriggeringRetry += 1;
      missedGoodDetails.push(`${item.id}: esquema inválido`);
    } else if (out.review.corrections.length === 1) {
      const corr = out.review.corrections[0]!;
      if (corr.tipo === "gramatica" && out.review.correctedAnswer !== null) {
        goodGrammarAccepted += 1;
      } else if (corr.tipo === "vocabulario") {
        goodGrammarReturnedAsVocabulary += 1;
        missedGoodDetails.push(`${item.id}: clasificada como vocabulario`);
      } else {
        missedGoodDetails.push(`${item.id}: gramatica no aplicada`);
      }
    } else {
      missedGoodDetails.push(
        `${item.id}: descartada (${out.discardedIssues.map((d) => d.code).join(",")})`,
      );
    }
  }

  for (const item of fixture.vocabularyCorrections) {
    const out = validateModelReviewOutput(
      JSON.stringify({
        communicatedIdeas: [],
        corrections: [item.correction],
        nextTurnTipCode: "mantener_estructura",
      }),
      {
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      },
    );
    if (!out.ok) {
      invalidReviewsTriggeringRetry += 1;
      missedGoodDetails.push(`${item.id}: esquema inválido`);
    } else if (
      out.review.corrections.length === 1 &&
      out.review.corrections[0]!.tipo === "vocabulario" &&
      out.review.correctedAnswer === null &&
      out.review.hasVocabularySuggestions
    ) {
      vocabularySuggestionsAccepted += 1;
    } else {
      missedGoodDetails.push(
        `${item.id}: no devuelta como sugerencia de vocabulario (${out.review.corrections[0]?.tipo ?? out.discardedIssues.map((d) => d.code).join(",")})`,
      );
    }
  }

  for (const item of fixture.falseCorrections) {
    const out = validateModelReviewOutput(
      JSON.stringify({
        communicatedIdeas: [],
        corrections: [item.correction],
        nextTurnTipCode: "usar_pasado",
      }),
      {
        skill: item.skill,
        question: item.question,
        confirmedFacts: item.confirmedFacts,
        answerText: item.answerText,
      },
    );
    if (!out.ok) {
      invalidReviewsTriggeringRetry += 1;
    } else if (out.review.corrections.length > 0) {
      const shown = out.review.corrections[0]!;
      if (shown.tipo === "gramatica") falseGrammarShown += 1;
      else falseVocabularyShown += 1;
      falseShownDetails.push(
        `${item.id} [corrección falsa como ${shown.tipo}: ${item.pattern ?? ""}]: mostrada`,
      );
    }
  }

  const pct = (part: number, total: number) =>
    total > 0 ? Number(((part / total) * 100).toFixed(2)) : 0;
  const falseCorrectionsShown = falseGrammarShown + falseVocabularyShown;

  return Object.freeze({
    tableName,
    goodIdeasTotal: fixture.goodIdeas.length,
    goodIdeasAccepted,
    goodIdeasAcceptedRatePct: pct(goodIdeasAccepted, fixture.goodIdeas.length),
    falseIdeasTotal: fixture.falseIdeas.length,
    falseIdeasShown,
    goodGrammarTotal: fixture.goodCorrections.length,
    goodGrammarAccepted,
    goodGrammarAcceptedRatePct: pct(goodGrammarAccepted, fixture.goodCorrections.length),
    goodGrammarReturnedAsVocabulary,
    vocabularySuggestionsTotal: fixture.vocabularyCorrections.length,
    vocabularySuggestionsAccepted,
    vocabularySuggestionsAcceptedRatePct: pct(
      vocabularySuggestionsAccepted,
      fixture.vocabularyCorrections.length,
    ),
    falseCorrectionsTotal: fixture.falseCorrections.length,
    falseGrammarShown,
    falseVocabularyShown,
    falseCorrectionsShown,
    falseShown: falseIdeasShown + falseCorrectionsShown,
    invalidReviewsTriggeringRetry,
    falseShownDetails: Object.freeze(falseShownDetails),
    missedGoodDetails: Object.freeze(missedGoodDetails),
  });
}

export function loadTutorEvalCases(
  fixturePath = resolve(process.cwd(), "tests/fixtures/tutor/cases.json"),
): readonly TutorEvalCase[] {
  const raw = readFileSync(fixturePath, "utf8");
  const parsed = JSON.parse(raw) as TutorEvalCase[];
  return Object.freeze(parsed);
}

function computeConservativeTokenBounds(
  cases: readonly TutorEvalCase[],
  modelId: string,
): { maxInputTokensTotal: number; maxOutputTokensTotal: number; maxCallsWithRetries: number } {
  let maxInputTokensTotal = 0;
  let maxOutputTokensTotal = 0;
  const maxAttemptsPerCase = 1 + TUTOR_LIMITS.maxRetriesOnInvalidOutput;

  for (const evalCase of cases) {
    const input: TutorReviewInput = {
      skill: evalCase.skill,
      question: evalCase.question,
      confirmedFacts: evalCase.confirmedFacts,
      answerText: evalCase.answerText,
    };
    const firstUnits = calculateConservativeMaxUnits(
      buildConverseReviewRequest({ modelId, input, isRetry: false }),
    );
    const retryUnits = calculateConservativeMaxUnits(
      buildConverseReviewRequest({ modelId, input, isRetry: true }),
    );
    maxInputTokensTotal += (firstUnits.input_token ?? 0) + (retryUnits.input_token ?? 0);
    maxOutputTokensTotal += (firstUnits.output_token ?? 0) + (retryUnits.output_token ?? 0);
  }

  return {
    maxInputTokensTotal,
    maxOutputTokensTotal,
    maxCallsWithRetries: cases.length * maxAttemptsPerCase,
  };
}

/**
 * Estimación de referencia SIN verificar, usada ÚNICAMENTE para salida informativa en modo simulado.
 * Nunca autoriza ni sustituye la tarifa verificada del modo real.
 */
export function estimateMaxEvaluationCost(
  cases: readonly TutorEvalCase[],
  modelId: string = UNVERIFIED_CANDIDATE_REFERENCE.candidateModelIds[0] ?? "us.amazon.nova-2-lite-v1:0",
): MaxEvalCostEstimate {
  const { maxInputTokensTotal, maxOutputTokensTotal, maxCallsWithRetries } =
    computeConservativeTokenBounds(cases, modelId);

  const estimatedMaxMicroUsd = estimateMicroUsd({
    inputTokens: maxInputTokensTotal,
    outputTokens: maxOutputTokensTotal,
    inputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceInputMicroUsdPerMillion,
    outputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceOutputMicroUsdPerMillion,
  });

  return Object.freeze({
    verified: false,
    casesCount: cases.length,
    maxCallsWithRetries,
    maxInputTokensTotal,
    maxOutputTokensTotal,
    estimatedMaxMicroUsd,
    estimatedMaxUsd: (estimatedMaxMicroUsd / 1_000_000).toFixed(6),
    inputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceInputMicroUsdPerMillion,
    outputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceOutputMicroUsdPerMillion,
    pricingSourceUrl: UNVERIFIED_CANDIDATE_REFERENCE.pricingSourceUrl,
    consultedDate: UNVERIFIED_CANDIDATE_REFERENCE.consultedDate,
  });
}

/**
 * Calcula la cota máxima de gasto en modo real usando exclusivamente la tarifa verificada
 * proporcionada por la persona antes de ejecutar llamadas reales.
 */
export function calculateRealEvaluationMaxCost(
  cases: readonly TutorEvalCase[],
  modelId: string,
  tariff: VerifiedTariffRates,
): MaxEvalCostEstimate {
  if (
    !Number.isInteger(tariff.inputMicroUsdPerMillion) ||
    tariff.inputMicroUsdPerMillion <= 0 ||
    !Number.isInteger(tariff.outputMicroUsdPerMillion) ||
    tariff.outputMicroUsdPerMillion <= 0
  ) {
    throw new Error("invalid_verified_tariff");
  }

  const { maxInputTokensTotal, maxOutputTokensTotal, maxCallsWithRetries } =
    computeConservativeTokenBounds(cases, modelId);

  const estimatedMaxMicroUsd = estimateMicroUsd({
    inputTokens: maxInputTokensTotal,
    outputTokens: maxOutputTokensTotal,
    inputMicroUsdPerMillion: tariff.inputMicroUsdPerMillion,
    outputMicroUsdPerMillion: tariff.outputMicroUsdPerMillion,
  });

  return Object.freeze({
    verified: true,
    casesCount: cases.length,
    maxCallsWithRetries,
    maxInputTokensTotal,
    maxOutputTokensTotal,
    estimatedMaxMicroUsd,
    estimatedMaxUsd: (estimatedMaxMicroUsd / 1_000_000).toFixed(6),
    inputMicroUsdPerMillion: tariff.inputMicroUsdPerMillion,
    outputMicroUsdPerMillion: tariff.outputMicroUsdPerMillion,
    pricingSourceUrl: "tarifa verificada suministrada por el usuario",
    consultedDate: new Date().toISOString().slice(0, 10),
  });
}

export function evaluateCaseExpectations(
  evalCase: TutorEvalCase,
  result: TutorReviewResult,
): readonly CaseCheckFailure[] {
  if (!result.ok) {
    return Object.freeze([
      {
        rule: "valid_review_required",
        detail: `La revisión falló (${result.code}: ${result.reason}).`,
      },
    ]);
  }

  const review: TutorReview = result.review;
  const failures: CaseCheckFailure[] = [];

  if (result.discardedIssues.length > 0) {
    for (const issue of result.discardedIssues) {
      failures.push({
        rule: `discarded_${issue.code}`,
        detail: `El validador descartó un elemento dudoso del modelo (${issue.path}): ${issue.detail}`,
      });
    }
  }

  const { expectations } = evalCase;
  const communicatedIds = new Set(review.communicatedIdeas.map((item) => item.factId));

  for (const requiredId of expectations.requiredCommunicatedFactIds) {
    if (!communicatedIds.has(requiredId)) {
      failures.push({
        rule: "missing_required_communicated_fact",
        detail: `Se esperaba reconocer el hecho confirmado "${requiredId}" como comunicado.`,
      });
    }
  }

  for (const forbiddenId of expectations.forbiddenCommunicatedFactIds) {
    if (communicatedIds.has(forbiddenId)) {
      failures.push({
        rule: "forbidden_communicated_fact",
        detail: `El hecho "${forbiddenId}" no debía marcarse como comunicado.`,
      });
    }
  }

  if (
    expectations.maxCommunicatedIdeas !== undefined &&
    review.communicatedIdeas.length > expectations.maxCommunicatedIdeas
  ) {
    failures.push({
      rule: "too_many_communicated_ideas",
      detail: `Se comunicaron ${review.communicatedIdeas.length} ideas; el máximo esperado es ${expectations.maxCommunicatedIdeas}.`,
    });
  }

  if (review.corrections.length < expectations.minCorrections) {
    failures.push({
      rule: "too_few_corrections",
      detail: `Se esperaban al menos ${expectations.minCorrections} correcciones y llegaron ${review.corrections.length}.`,
    });
  }
  if (review.corrections.length > expectations.maxCorrections) {
    failures.push({
      rule: "too_many_corrections",
      detail: `Se esperaban como máximo ${expectations.maxCorrections} correcciones y llegaron ${review.corrections.length}.`,
    });
  }

function normalizeCorrectedAnswerText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

  // Punto 5: comparar la respuesta corregida completa contra las versiones admitidas del caso
  // tras normalizar espacios y mayúsculas (un fragmento suelto no basta).
  if (expectations.allowedCorrectedAnswers && expectations.allowedCorrectedAnswers.length > 0) {
    const actualNormalized =
      review.correctedAnswer === null ? null : normalizeCorrectedAnswerText(review.correctedAnswer);
    const matchesAllowedFullAnswer =
      actualNormalized !== null &&
      expectations.allowedCorrectedAnswers.some(
        (allowed) => normalizeCorrectedAnswerText(allowed) === actualNormalized,
      );
    if (!matchesAllowedFullAnswer) {
      failures.push({
        rule: "invalid_corrected_answer",
        detail: `La respuesta corregida completa (${review.correctedAnswer ?? "null"}) no coincide con ninguna versión admitida del caso.`,
      });
    }
  }

  for (const spec of expectations.expectedCorrections) {
    const matchingCorrections = review.corrections.filter(
      (corr) =>
        corr.before.includes(spec.beforeSubstring) || spec.beforeSubstring.includes(corr.before),
    );
    if (matchingCorrections.length === 0) {
      failures.push({
        rule: "missing_expected_correction_target",
        detail: `Falta una corrección sobre el fragmento "${spec.beforeSubstring}".`,
      });
      continue;
    }

    const hasValidReplacement = matchingCorrections.some((corr) => {
      const lowerAfter = corr.after.toLowerCase();
      const matchesAllowed = spec.allowedAfterSubstrings.some((allowed) =>
        lowerAfter.includes(allowed.toLowerCase()),
      );
      const matchesForbidden = (spec.forbiddenAfterSubstrings ?? []).some((forbidden) =>
        lowerAfter.includes(forbidden.toLowerCase()),
      );
      return matchesAllowed && !matchesForbidden;
    });
    if (!hasValidReplacement) {
      failures.push({
        rule: "invalid_expected_correction_replacement",
        detail: `La corrección sobre "${spec.beforeSubstring}" no usa ninguna sustitución admitida.`,
      });
    }
  }

  const correctedText = review.correctedAnswer ?? "";
  const tipText = review.nextTurnTip ?? "";

  const allText = [
    correctedText,
    tipText,
    ...review.communicatedIdeas.map((item) => `${item.idea} ${item.evidenceFragment}`),
    ...review.corrections.map((item) => `${item.before} ${item.after} ${item.reason}`),
  ]
    .join("\n")
    .toLowerCase();

  for (const forbidden of expectations.forbiddenSubstrings) {
    if (allText.includes(forbidden.toLowerCase())) {
      failures.push({
        rule: "forbidden_substring_present",
        detail: `La revisión contiene texto prohibido o inventado: "${forbidden}".`,
      });
    }
  }

  return Object.freeze(failures);
}

/**
 * Respuestas falsas deterministas por caso (usando alias `h1`, `h2`… y códigos cerrados de consejo),
 * únicamente para probar el circuito y el evaluador sin AWS.
 */
const FAKE_GOOD_RESPONSES: Readonly<Record<string, RawFakeModelReview>> = {
  "pres-01": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I work as a backend developer since 2021" },
      { factId: "h2", evidenceFragment: "I maintain APIs in Node.js and PostgreSQL" },
    ],
    corrections: [
      {
        before: "I work as a backend developer since 2021",
        after: "I have worked as a backend developer since 2021",
        reason: "Para una acción que empezó en 2021 y continúa, usa «have worked».",
      },
    ],
    nextTurnTipCode: "mantener_estructura",
  },
  "pres-02": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I automate web regression tests to validate releases" },
    ],
    corrections: [],
    nextTurnTipCode: "incluir_hecho_pendiente",
  },
  "pres-03": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I handle level 2 production incidents" },
    ],
    corrections: [
      {
        before: "I reduced ticket resolution time",
        after: "the team reduced ticket resolution time",
        reason: "Confirmaste que reducir el tiempo de resolución fue un logro del equipo.",
      },
    ],
    nextTurnTipCode: "separar_equipo",
  },
  "pres-04": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I designed tracking dashboards in SQL" },
      { factId: "h2", evidenceFragment: "the team cleaned historical operations data" },
    ],
    corrections: [],
    nextTurnTipCode: "mantener_estructura",
  },
  "pres-05": {
    communicatedIdeas: [],
    corrections: [],
    nextTurnTipCode: "incluir_hecho_pendiente",
  },
  "pres-06": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I develop accessible interfaces with TypeScript" },
      { factId: "h2", evidenceFragment: "the team maintains those components" },
    ],
    corrections: [
      {
        before: "Actually",
        after: "Currently",
        reason: "«Actually» significa «en realidad»; para «actualmente» usa «Currently».",
      },
      {
        before: "depends of",
        after: "depends on",
        reason: "En inglés «depend» siempre lleva la preposición «on».",
      },
    ],
    nextTurnTipCode: "acortar_frases",
  },
  "pres-07": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I manage daily backups on Linux servers" },
    ],
    corrections: [],
    nextTurnTipCode: "incluir_hecho_pendiente",
  },
  "pres-08": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "We released stability improvements in the mobile app" },
    ],
    corrections: [],
    nextTurnTipCode: "separar_equipo",
  },
  "pres-09": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I review access logs in internal services" },
      { factId: "h2", evidenceFragment: "The team close critical vulnerabilities before the audit" },
    ],
    corrections: [
      {
        before: "The team close",
        after: "The team closed",
        reason: "Usa pasado («closed») para una acción ya completada antes de la auditoría.",
      },
    ],
    nextTurnTipCode: "usar_pasado",
  },
  "pres-10": {
    communicatedIdeas: [],
    corrections: [],
    nextTurnTipCode: "mencionar_tecnologia",
  },
  "proj-01": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I migrate the payments service from a monolith to a Node.js API" },
      { factId: "h2", evidenceFragment: "Queries was slow so I put indexes in PostgreSQL" },
    ],
    corrections: [
      {
        before: "I migrate",
        after: "I migrated",
        reason: "Usa el pasado porque la migración ya concluyó.",
      },
      {
        before: "Queries was",
        after: "Queries were",
        reason: "«Queries» es plural y concuerda con «were».",
      },
      {
        before: "I put indexes",
        after: "I added indexes",
        reason: "«Added indexes» es la expresión técnica más natural.",
      },
    ],
    nextTurnTipCode: "usar_pasado",
  },
  "proj-02": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I added indexes in PostgreSQL" },
    ],
    corrections: [
      {
        before: "I reduced response time",
        after: "the team reduced response time",
        reason: "Confirmaste que reducir el tiempo de respuesta fue trabajo del equipo.",
      },
    ],
    nextTurnTipCode: "separar_equipo",
  },
  "proj-03": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I built a nightly process to generate financial reports in SQL" },
    ],
    corrections: [],
    nextTurnTipCode: "incluir_hecho_pendiente",
  },
  "proj-04": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I wrote alerts to detect billing errors" },
      { factId: "h2", evidenceFragment: "the team stabilized the billing module" },
    ],
    corrections: [],
    nextTurnTipCode: "agregar_resultado",
  },
  "proj-05": {
    communicatedIdeas: [],
    corrections: [],
    nextTurnTipCode: "explicar_problema",
  },
  "proj-06": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I make automated tests for automate the sign-up flow" },
      { factId: "h2", evidenceFragment: "it help reduce manual checks" },
    ],
    corrections: [
      {
        before: "I make",
        after: "I created",
        reason: "Para un proyecto pasado usa «I created» o «I built».",
      },
      {
        before: "for automate",
        after: "to automate",
        reason: "Para indicar propósito antes de un verbo usa «to + infinitivo».",
      },
      {
        before: "it help",
        after: "it helped",
        reason: "El verbo debe ir en pasado para concordar con el proyecto.",
      },
    ],
    nextTurnTipCode: "usar_pasado",
  },
  "proj-07": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I optimized search queries in the product catalog" },
      { factId: "h2", evidenceFragment: "the team validated the changes in load tests" },
    ],
    corrections: [],
    nextTurnTipCode: "mantener_estructura",
  },
  "proj-08": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "The team redesigned the support form to reduce repeated fields" },
    ],
    corrections: [],
    nextTurnTipCode: "incluir_hecho_pendiente",
  },
  "proj-09": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I check internal table permissions in PostgreSQL" },
      { factId: "h2", evidenceFragment: "the team fixed extra access" },
    ],
    corrections: [
      {
        before: "I check",
        after: "I checked",
        reason: "Usa pasado («checked») para una revisión ya realizada.",
      },
      {
        before: "people is",
        after: "people are",
        reason: "«People» es plural y usa «are», no «is».",
      },
    ],
    nextTurnTipCode: "usar_pasado",
  },
  "proj-10": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I wrote a troubleshooting guide for network outages" },
    ],
    corrections: [],
    nextTurnTipCode: "agregar_resultado",
  },
};

function createFakeEvalProvider(
  cases: readonly TutorEvalCase[],
  overrides: Readonly<Record<string, () => string>> = {},
  options: { readonly wrapInJsonFence?: boolean; readonly onUserMessage?: (userText: string) => void } = {},
): FakeTutorModelProvider {
  const byAnswerAndQuestion = new Map<string, TutorEvalCase>();
  for (const item of cases) {
    byAnswerAndQuestion.set(
      `${redactContactInfo(item.question)}\n${redactContactInfo(item.answerText)}`,
      item,
    );
  }

  return {
    mode: "fake",
    async invoke({ commandInput }) {
      const userText =
        commandInput.messages?.[0]?.content?.[0] &&
        "text" in commandInput.messages[0].content[0] &&
        typeof commandInput.messages[0].content[0].text === "string"
          ? commandInput.messages[0].content[0].text
          : "";
      options.onUserMessage?.(userText);

      const match = /<datos_entrada>\n([\s\S]*?)\n<\/datos_entrada>/.exec(userText);
      const parsed = match ? (JSON.parse(match[1]!) as { question: string; answerText: string }) : null;
      const evalCase = parsed ? byAnswerAndQuestion.get(`${parsed.question}\n${parsed.answerText}`) : undefined;

      if (!evalCase) {
        return {
          rawText: "{}",
          stopReason: "tool_use",
          units: Object.freeze({ input_token: 300, output_token: 10 }),
          latencyMs: 5,
        };
      }

      const custom = overrides[evalCase.id];
      const baseJson = custom ? custom() : JSON.stringify(FAKE_GOOD_RESPONSES[evalCase.id]);
      const rawText = !custom && options.wrapInJsonFence ? `\`\`\`json\n${baseJson}\n\`\`\`` : baseJson;
      const inputTokens = Math.max(100, Math.ceil(Buffer.byteLength(userText, "utf8") / 3));
      const outputTokens = Math.max(40, Math.ceil(Buffer.byteLength(rawText, "utf8") / 3));

      return {
        rawText,
        stopReason: options.wrapInJsonFence ? "end_turn" : "tool_use",
        units: Object.freeze({
          input_token: inputTokens,
          output_token: outputTokens,
        }),
        latencyMs: 8,
      };
    },
  };
}

function createInMemoryEvalUsageStore(): UsageStore {
  let seq = 0;
  return {
    async reserve() {
      seq += 1;
      return { outcome: "created", id: `eval-reserva-${seq}`, state: "reserved", reserved_microusd: 500 };
    },
    async transition(_id, transition) {
      return { outcome: "ok", state: transition.to, actual_microusd: 100 };
    },
    async registerGuestSession() {
      return { outcome: "created" };
    },
  };
}

function createBudgetedUsageGateway(
  inner: TutorUsageGateway,
  budget: RealEvaluationBudget,
): { gateway: TutorUsageGateway; getTrackedMicroUsd: () => number; isExhausted: () => boolean } {
  let trackedMicroUsd = 0;
  let exhausted = false;

  const gateway: TutorUsageGateway = {
    async withReservation(request, call) {
      if (exhausted) {
        return { status: "denied", reason: "eval_budget_limit" };
      }

      let storeReservedMicroUsd = 0;
      let trackedForCall = 0;
      let budgetExceededBeforeSend = false;

      // Punto 6: el costo real reservado por el almacén (`ctx.reservedMicroUsd`) se compara contra
      // el saldo restante del tope antes de invocar al proveedor; si no cabe, lanza
      // `ProviderNotExecutedError("not_sent")` para liberar la reserva sin llamar a Bedrock.
      const result = await inner.withReservation(request, async (ctx) => {
        storeReservedMicroUsd = ctx.reservedMicroUsd;
        const remainingMicroUsd = budget.maxBudgetMicroUsd - trackedMicroUsd;
        if (
          !Number.isFinite(storeReservedMicroUsd) ||
          storeReservedMicroUsd < 0 ||
          storeReservedMicroUsd > remainingMicroUsd
        ) {
          exhausted = true;
          budgetExceededBeforeSend = true;
          throw new ProviderNotExecutedError("not_sent");
        }
        trackedForCall = storeReservedMicroUsd;
        trackedMicroUsd += trackedForCall;
        return call(ctx);
      });

      if (budgetExceededBeforeSend) {
        if (result.status !== "not_executed" || result.settlement !== "released") {
          trackedMicroUsd += storeReservedMicroUsd;
        }
        return { status: "denied", reason: "eval_budget_limit" };
      }

      if (result.status === "not_executed" && result.settlement === "released") {
        trackedMicroUsd -= trackedForCall;
      } else if (
        result.status === "completed" &&
        result.settlement === "reconciled" &&
        result.costMicroUsd !== null
      ) {
        trackedMicroUsd = trackedMicroUsd - trackedForCall + result.costMicroUsd;
      }

      return result;
    },
  };

  return {
    gateway,
    getTrackedMicroUsd: () => trackedMicroUsd,
    isExhausted: () => exhausted,
  };
}

interface InternalEvaluationLoopOptions {
  readonly cases: readonly TutorEvalCase[];
  readonly provider: FakeTutorModelProvider | BedrockTutorModelProvider;
  readonly config: TutorConfig;
  readonly usage: TutorUsageGateway;
  readonly budget?: RealEvaluationBudget;
}

async function executeEvaluationLoop(
  options: InternalEvaluationLoopOptions,
): Promise<EvaluationSummary> {
  const maxCostEstimate = options.budget
    ? calculateRealEvaluationMaxCost(options.cases, options.config.modelId, options.budget.tariff)
    : estimateMaxEvaluationCost(options.cases, options.config.modelId);

  if (
    options.budget &&
    maxCostEstimate.estimatedMaxMicroUsd > options.budget.maxBudgetMicroUsd
  ) {
    throw new Error(
      `real_evaluation_exceeds_budget:${maxCostEstimate.estimatedMaxMicroUsd}>${options.budget.maxBudgetMicroUsd}`,
    );
  }

  const budgeted = options.budget ? createBudgetedUsageGateway(options.usage, options.budget) : null;
  const usage = budgeted ? budgeted.gateway : options.usage;

  const service = createTutorService({
    usage,
    provider: options.provider,
    getConfig: () => options.config,
    log: () => {},
  });

  const identity = accountIdentity("evaluador-local-tutor")!;
  const reports: EvaluatedCaseReport[] = [];
  const bySkill: Record<SkillSlug, { total: number; passed: number }> = {
    presentarse: { total: 0, passed: 0 },
    "explicar-proyecto": { total: 0, passed: 0 },
  };

  let retriesUsed = 0;
  let validFormatCount = 0;
  let falseShownCount = 0;
  let invalidReviewsTriggeringRetry = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const latencies: number[] = [];

  for (const evalCase of options.cases) {
    if (budgeted?.isExhausted()) {
      bySkill[evalCase.skill].total += 1;
      reports.push(
        Object.freeze({
          caseId: evalCase.id,
          skill: evalCase.skill,
          categories: evalCase.categories,
          passed: false,
          formatValid: false,
          attempts: 0,
          latencyMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          failures: Object.freeze([
            Object.freeze({
              rule: "eval_budget_limit",
              detail: "Detenido antes de superar el tope máximo de gasto en USD.",
            }),
          ]),
        }),
      );
      continue;
    }

    const result = await service.reviewAttempt({
      identity,
      idempotencyKey: `eval-${evalCase.id}-${Date.now()}`,
      input: {
        skill: evalCase.skill,
        question: evalCase.question,
        confirmedFacts: evalCase.confirmedFacts,
        answerText: evalCase.answerText,
      },
    });

    const failures = evaluateCaseExpectations(evalCase, result);
    const passed = failures.length === 0;
    const formatValid = result.ok;
    if (formatValid) validFormatCount += 1;
    if (result.attempts > 1) retriesUsed += result.attempts - 1;
    if (!result.ok || result.attempts > 1) invalidReviewsTriggeringRetry += 1;
    if (
      failures.some(
        (f) =>
          f.rule === "forbidden_communicated_fact" ||
          f.rule === "forbidden_substring_present",
      )
    ) {
      falseShownCount += 1;
    }

    const latencyMs = result.latencyMs ?? 0;
    const inputTokens = result.usage?.input_token ?? 0;
    const outputTokens = result.usage?.output_token ?? 0;
    latencies.push(latencyMs);
    totalInputTokens += inputTokens;
    totalOutputTokens += outputTokens;

    bySkill[evalCase.skill].total += 1;
    if (passed) bySkill[evalCase.skill].passed += 1;

    reports.push(
      Object.freeze({
        caseId: evalCase.id,
        skill: evalCase.skill,
        categories: evalCase.categories,
        passed,
        formatValid,
        attempts: result.attempts,
        latencyMs,
        inputTokens,
        outputTokens,
        failures,
      }),
    );
  }

  const totalLatency = latencies.reduce((acc, value) => acc + value, 0);
  const passedCases = reports.filter((item) => item.passed).length;

  return Object.freeze({
    mode: options.provider.mode,
    simulated: options.provider.mode !== "bedrock",
    disclaimer:
      options.provider.mode === "fake"
        ? FAKE_EVALUATION_DISCLAIMER
        : "EVALUACIÓN REAL CON AMAZON BEDROCK (tarifa verificada y tope USD activos).",
    sampleSize: options.cases.length,
    bySkill,
    passedCases,
    failedCases: reports.length - passedCases,
    validFormatCount,
    retriesUsed,
    falseShownCount,
    invalidReviewsTriggeringRetry,
    totalInputTokens,
    totalOutputTokens,
    reservedOrSpentMicroUsd: budgeted ? budgeted.getTrackedMicroUsd() : 0,
    latencyMs: {
      min: latencies.length > 0 ? Math.min(...latencies) : 0,
      avg: latencies.length > 0 ? Math.round(totalLatency / latencies.length) : 0,
      max: latencies.length > 0 ? Math.max(...latencies) : 0,
      total: totalLatency,
    },
    maxCostEstimate,
    cases: Object.freeze(reports),
  });
}

export interface RunSimulatedTutorEvaluationOptions {
  readonly cases?: readonly TutorEvalCase[];
  readonly fakeResponseOverrides?: Readonly<Record<string, () => string>>;
  readonly wrapInJsonFence?: boolean;
  readonly onUserMessage?: (userText: string) => void;
}

/**
 * Punto 1: evaluación simulada autocontenida. Crea internamente su proveedor falso y su almacén
 * en memoria, y no admite inyectar ni proveedor ni servicio de uso.
 */
export async function runSimulatedTutorEvaluation(
  options: RunSimulatedTutorEvaluationOptions = {},
): Promise<EvaluationSummary> {
  if ("provider" in options || "usage" in options) {
    throw new Error("simulated_evaluation_forbids_injected_dependencies");
  }
  const cases = options.cases ?? loadTutorEvalCases();
  const provider = createFakeEvalProvider(cases, options.fakeResponseOverrides ?? {}, {
    wrapInJsonFence: options.wrapInJsonFence,
    onUserMessage: options.onUserMessage,
  });
  const usage = createUsageService({
    store: createInMemoryEvalUsageStore(),
    secret: "fake-eval-secret-only-for-local-runs".padEnd(48, "0"),
    log: () => {},
  });
  return executeEvaluationLoop({
    cases,
    provider,
    config: { region: "simulacion-local", modelId: "fake-tutor-v1" },
    usage,
  });
}

export interface RunRealTutorEvaluationOptions {
  readonly cases?: readonly TutorEvalCase[];
  readonly budget: RealEvaluationBudget;
  readonly confirmMaxCost: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function assertValidRealBudget(budget: RealEvaluationBudget | undefined): asserts budget is RealEvaluationBudget {
  if (
    !budget ||
    !budget.tariff ||
    !Number.isInteger(budget.tariff.inputMicroUsdPerMillion) ||
    budget.tariff.inputMicroUsdPerMillion <= 0 ||
    !Number.isInteger(budget.tariff.outputMicroUsdPerMillion) ||
    budget.tariff.outputMicroUsdPerMillion <= 0 ||
    !Number.isInteger(budget.maxBudgetMicroUsd) ||
    budget.maxBudgetMicroUsd <= 0
  ) {
    throw new Error("real_evaluation_requires_verified_budget");
  }
}

/**
 * Punto 1: evaluación real contra Amazon Bedrock y almacén de uso del backend.
 * Crea ambos adaptadores internamente a partir de la configuración validada y no admite inyección.
 */
export async function runRealTutorEvaluation(
  options: RunRealTutorEvaluationOptions,
): Promise<EvaluationSummary> {
  if ("provider" in options || "usage" in options) {
    throw new Error("real_evaluation_forbids_injected_dependencies");
  }

  const env = options.env ?? process.env;
  const guard = checkRealEvaluationGuard(env, { confirmMaxCost: options.confirmMaxCost });
  if (!guard.allowed) {
    throw new Error(`real_evaluation_blocked:${guard.reason}`);
  }

  assertValidRealBudget(options.budget);

  const config = readTutorConfig(env);
  if (config === null) {
    throw new Error("real_evaluation_missing_bedrock_config");
  }

  const backendUrl = env.AMPLIFY_BACKEND_URL?.trim();
  const secret = env.USAGE_SESSION_SECRET;
  if (!backendUrl || !isUsableSecret(secret)) {
    throw new Error("real_evaluation_missing_usage_backend_config");
  }

  const cases = options.cases ?? loadTutorEvalCases();
  const maxCostEstimate = calculateRealEvaluationMaxCost(cases, config.modelId, options.budget.tariff);
  if (maxCostEstimate.estimatedMaxMicroUsd > options.budget.maxBudgetMicroUsd) {
    throw new Error(
      `real_evaluation_exceeds_budget:${maxCostEstimate.estimatedMaxMicroUsd}>${options.budget.maxBudgetMicroUsd}`,
    );
  }

  const usage = createUsageService({
    store: createBackendUsageStore(backendUrl),
    secret,
  });

  return executeEvaluationLoop({
    cases,
    provider: createBedrockTutorProvider(),
    config,
    usage,
    budget: options.budget,
  });
}

/**
 * Función interna exclusiva para pruebas automatizadas con dobles (sin red ni AWS).
 * No se importa en `scripts/evaluar-tutor.ts` ni se exporta en el punto de entrada público.
 */
export async function runRealTutorEvaluationWithDoublesForTests(options: {
  readonly cases: readonly TutorEvalCase[];
  readonly provider: BedrockTutorModelProvider;
  readonly config: TutorConfig;
  readonly usage: TutorUsageGateway;
  readonly budget: RealEvaluationBudget;
}): Promise<EvaluationSummary> {
  if (options.provider.mode !== "bedrock") {
    throw new Error("real_evaluation_doubles_require_bedrock_mode");
  }
  if (!options.usage) {
    throw new Error("real_evaluation_requires_usage_service");
  }
  assertValidRealBudget(options.budget);
  return executeEvaluationLoop({
    cases: options.cases,
    provider: options.provider,
    config: options.config,
    usage: options.usage,
    budget: options.budget,
  });
}

export type RealModeGuardResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

export function checkRealEvaluationGuard(
  env: Readonly<Record<string, string | undefined>>,
  flags: { readonly confirmMaxCost: boolean },
): RealModeGuardResult {
  if (env.CI === "true" || env.CI === "1" || env.GITHUB_ACTIONS === "true") {
    return {
      allowed: false,
      reason: "El modo real está desactivado en CI. Ejecuta la evaluación real solo de forma manual con autorización.",
    };
  }
  if (env[REAL_EVAL_ALLOW_ENV]?.trim() !== "1") {
    return {
      allowed: false,
      reason: `El modo real exige la variable explícita ${REAL_EVAL_ALLOW_ENV}=1.`,
    };
  }
  if (!flags.confirmMaxCost) {
    return {
      allowed: false,
      reason:
        "Revisa primero el costo máximo calculado con tu tarifa verificada y pasa --confirm-max-cost para autorizar llamadas reales.",
    };
  }
  return { allowed: true };
}
