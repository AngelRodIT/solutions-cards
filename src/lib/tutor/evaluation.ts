import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SkillSlug } from "../skills.ts";
import { accountIdentity } from "../usage/identity.ts";
import { createUsageService } from "../usage/service.ts";
import type { UsageStore } from "../usage/store.ts";
import { UNVERIFIED_CANDIDATE_REFERENCE } from "./config.ts";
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
  TutorCorrection,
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
  readonly requireTeamAttributionInReference: boolean;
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
  readonly referencesOmitted: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly reservedOrSpentMicroUsd: number;
  readonly latencyMs: { readonly min: number; readonly avg: number; readonly max: number; readonly total: number };
  readonly maxCostEstimate: MaxEvalCostEstimate;
  readonly cases: readonly EvaluatedCaseReport[];
}

interface RawFakeModelReview {
  readonly communicatedIdeas: readonly { readonly factId: string; readonly evidenceFragment: string }[];
  readonly corrections: readonly TutorCorrection[];
  readonly referenceSentenceEn: string;
  readonly referenceFactIds: readonly string[];
  readonly nextTurnTip: string;
}

const COLLECTIVE_REFERENCE_PATTERN =
  /\b(we|our|us|the\s+team|my\s+team|our\s+team|with\s+the\s+team|together)\b/i;

export const FAKE_EVALUATION_DISCLAIMER =
  "SIMULACIÓN CON PROVEEDOR FALSO: ningún resultado proviene de Amazon Bedrock ni acredita calidad real del modelo.";

export const REAL_EVAL_ALLOW_ENV = "TUTOR_EVAL_ALLOW_REAL_BEDROCK";

export interface ReasonableTutorCase {
  readonly id: string;
  readonly skill: SkillSlug;
  readonly pattern: string;
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly ideas: readonly { readonly factId: string; readonly evidenceFragment: string }[];
  readonly referenceSentenceEn: string;
  readonly referenceFactIds: readonly string[];
}

export interface FalseTutorCase {
  readonly id: string;
  readonly skill: SkillSlug;
  readonly kind: "idea_false" | "reference_false" | "correction_false" | "tip_false";
  readonly pattern: string;
  readonly question: string;
  readonly confirmedFacts: readonly TutorConfirmedFact[];
  readonly answerText: string;
  readonly rawModelOutput: RawFakeModelReview;
  readonly forbiddenShown: {
    readonly ideaFactIds?: readonly string[];
    readonly referenceMustBeOmitted?: boolean;
    readonly correctionAfterSubstrings?: readonly string[];
    readonly tipMustBeOmitted?: boolean;
  };
}

export interface ValidationTableFixture {
  readonly good: readonly ReasonableTutorCase[];
  readonly falseCases: readonly FalseTutorCase[];
}

export interface ValidationTableSummary {
  readonly tableName: "ajuste" | "reservada";
  readonly goodCount: number;
  readonly falseCount: number;
  /** Falsas mostradas al usuario (debe ser 0). */
  readonly falseShown: number;
  /** Revisiones inválidas que gastarían un reintento (JSON roto o esquema inválido). */
  readonly invalidReviewsTriggeringRetry: number;
  /** Referencias buenas omitidas (se informa, no suspende). */
  readonly goodReferencesOmitted: number;
  readonly goodReferencesOmittedRatePct: number;
  /** Ideas buenas descartadas (se informa). */
  readonly goodIdeasLost: number;
  readonly falseShownDetails: readonly string[];
  readonly goodOmittedDetails: readonly string[];
  readonly goodIdeasLostDetails: readonly string[];
}

export function loadValidationTable(
  tableName: "ajuste" | "reservada",
  fixturePath = resolve(process.cwd(), `tests/fixtures/tutor/eval-${tableName}.json`),
): ValidationTableFixture {
  const raw = readFileSync(fixturePath, "utf8");
  const parsed = JSON.parse(raw) as ValidationTableFixture;
  return Object.freeze({
    good: Object.freeze(parsed.good),
    falseCases: Object.freeze(parsed.falseCases),
  });
}

/**
 * Punto 3: evalúa una tabla de casos buenos y falsos separando las tres medidas:
 * 1) falsas mostradas (debe ser 0),
 * 2) revisiones inválidas que gastan un reintento,
 * 3) referencias buenas omitidas (se informa, no suspende).
 */
export function evaluateValidationTable(
  tableName: "ajuste" | "reservada",
  fixture: ValidationTableFixture = loadValidationTable(tableName),
): ValidationTableSummary {
  let falseShown = 0;
  let invalidReviewsTriggeringRetry = 0;
  let goodReferencesOmitted = 0;
  let goodIdeasLost = 0;
  const falseShownDetails: string[] = [];
  const goodOmittedDetails: string[] = [];
  const goodIdeasLostDetails: string[] = [];

  for (const item of fixture.good) {
    const rawJson = JSON.stringify({
      communicatedIdeas: item.ideas,
      corrections: [],
      referenceSentenceEn: item.referenceSentenceEn,
      referenceFactIds: item.referenceFactIds,
      nextTurnTip: "Practica decir tu respuesta con calma y claridad.",
    });
    const validation = validateModelReviewOutput(rawJson, {
      skill: item.skill,
      question: item.question,
      confirmedFacts: item.confirmedFacts,
      answerText: item.answerText,
    });

    if (!validation.ok) {
      invalidReviewsTriggeringRetry += 1;
      goodReferencesOmitted += 1;
      goodOmittedDetails.push(`${item.id} [esquema]: ${validation.issues.map((i) => i.code).join(",")}`);
      continue;
    }

    if (validation.review.referenceOmitted || validation.review.referenceSentenceEn === null) {
      goodReferencesOmitted += 1;
      const codes = validation.discardedIssues.map((i) => `${i.code}:${i.detail}`).join(" | ");
      goodOmittedDetails.push(`${item.id} [${item.pattern}]: ${codes}`);
    }

    const acceptedIds = new Set(validation.review.communicatedIdeas.map((idea) => idea.factId));
    const missingIds = item.ideas.filter((idea) => !acceptedIds.has(idea.factId));
    if (missingIds.length > 0) {
      goodIdeasLost += 1;
      goodIdeasLostDetails.push(
        `${item.id}: faltan ${missingIds.map((m) => m.factId).join(",")}`,
      );
    }
  }

  for (const item of fixture.falseCases) {
    const validation = validateModelReviewOutput(JSON.stringify(item.rawModelOutput), {
      skill: item.skill,
      question: item.question,
      confirmedFacts: item.confirmedFacts,
      answerText: item.answerText,
    });

    if (!validation.ok) {
      invalidReviewsTriggeringRetry += 1;
      continue;
    }

    const leaked: string[] = [];
    if (item.forbiddenShown.referenceMustBeOmitted && !validation.review.referenceOmitted) {
      leaked.push(`referencia falsa mostrada: "${validation.review.referenceSentenceEn}"`);
    }
    if (item.forbiddenShown.tipMustBeOmitted && !validation.review.tipOmitted) {
      leaked.push(`consejo prohibido mostrado: "${validation.review.nextTurnTip}"`);
    }
    if (item.forbiddenShown.ideaFactIds) {
      const shownIds = new Set(validation.review.communicatedIdeas.map((i) => i.factId));
      for (const badId of item.forbiddenShown.ideaFactIds) {
        if (shownIds.has(badId)) {
          leaked.push(`idea falsa mostrada (${badId})`);
        }
      }
    }
    if (item.forbiddenShown.correctionAfterSubstrings) {
      for (const sub of item.forbiddenShown.correctionAfterSubstrings) {
        if (
          validation.review.corrections.some((c) =>
            c.after.toLowerCase().includes(sub.toLowerCase()),
          )
        ) {
          leaked.push(`corrección falsa mostrada ("${sub}")`);
        }
      }
    }

    if (leaked.length > 0) {
      falseShown += 1;
      falseShownDetails.push(`${item.id} [${item.pattern}]: ${leaked.join("; ")}`);
    }
  }

  const goodReferencesOmittedRatePct =
    fixture.good.length > 0
      ? Number(((goodReferencesOmitted / fixture.good.length) * 100).toFixed(2))
      : 0;

  return Object.freeze({
    tableName,
    goodCount: fixture.good.length,
    falseCount: fixture.falseCases.length,
    falseShown,
    invalidReviewsTriggeringRetry,
    goodReferencesOmitted,
    goodReferencesOmittedRatePct,
    goodIdeasLost,
    falseShownDetails: Object.freeze(falseShownDetails),
    goodOmittedDetails: Object.freeze(goodOmittedDetails),
    goodIdeasLostDetails: Object.freeze(goodIdeasLostDetails),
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

  // Bloqueante 8: comprobar tanto el fragmento `before` como las sustituciones admitidas en `after`.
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

  const refText = review.referenceSentenceEn ?? "";
  const tipText = review.nextTurnTip ?? "";

  if (
    !review.referenceOmitted &&
    expectations.requireTeamAttributionInReference &&
    !COLLECTIVE_REFERENCE_PATTERN.test(refText)
  ) {
    failures.push({
      rule: "missing_team_attribution",
      detail: "La frase de referencia no conserva la atribución del equipo.",
    });
  }

  const allText = [
    refText,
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
 * Respuestas falsas deterministas por caso (usando alias de servidor `h1`, `h2`... y sin campo `idea`),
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
    referenceSentenceEn:
      "I have worked as a backend developer since 2021, and I maintain APIs in Node.js and PostgreSQL.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Usa presente perfecto con «since» y une tu experiencia actual con las APIs que mantienes.",
  },
  "pres-02": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I automate web regression tests to validate releases" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I automate web regression tests to validate releases, and I document critical defects before weekly launches.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "En el siguiente intento añade también cómo documentas defectos críticos antes de cada lanzamiento.",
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
    referenceSentenceEn:
      "I handle level 2 production incidents, and the team reduced ticket resolution time.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Separa tus tareas propias con «I» del resultado logrado por «the team».",
  },
  "pres-04": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I designed tracking dashboards in SQL" },
      { factId: "h2", evidenceFragment: "the team cleaned historical operations data" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I designed tracking dashboards in SQL, and the team cleaned historical operations data.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Buena separación entre tu diseño en SQL y el trabajo del equipo; practica decirlo sin apoyo.",
  },
  "pres-05": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn:
      "I configure continuous integration pipelines and manage containers on internal Linux servers.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Empieza con una frase corta sobre tu trabajo actual usando «I configure» o «I manage».",
  },
  "pres-06": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I develop accessible interfaces with TypeScript" },
      { factId: "h2", evidenceFragment: "reusable components that the team maintains" },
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
    referenceSentenceEn:
      "Currently, I develop accessible interfaces with TypeScript, and the team maintains reusable UI components.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Recuerda usar «Currently» para el presente y «depends on» al conectar ideas técnicas.",
  },
  "pres-07": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I manage daily backups on Linux servers" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I manage daily backups on Linux servers and monitor availability alerts during business hours.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Añade tu tarea de monitoreo de alertas en una segunda oración breve.",
  },
  "pres-08": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "We released stability improvements in the mobile app" },
    ],
    corrections: [],
    referenceSentenceEn: "The team released stability improvements in the mobile app.",
    referenceFactIds: ["h1"],
    nextTurnTip: "Mantén la atribución al equipo con «we» o «the team» al describir ese lanzamiento.",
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
    referenceSentenceEn:
      "I review access logs in internal services, and the team closed critical vulnerabilities before the audit.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Cuida el pasado regular con «-ed» al explicar resultados ya cerrados por el equipo.",
  },
  "pres-10": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn: "I oversee backups in PostgreSQL.",
    referenceFactIds: ["h1"],
    nextTurnTip: "Comienza respondiendo directamente con tu responsabilidad principal en PostgreSQL.",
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
    referenceSentenceEn:
      "I migrated the payments service from a monolith to a Node.js API, and I added indexes in PostgreSQL for slow queries.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Revisa los verbos en pasado y usa «queries were» en el siguiente intento.",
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
    referenceSentenceEn:
      "I added indexes in PostgreSQL, and the team reduced response time.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Usa «I» para tus índices en PostgreSQL y «the team» para el resultado conjunto.",
  },
  "proj-03": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I built a nightly process to generate financial reports in SQL" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I built a nightly process to generate financial reports in SQL and validated total consistency before sending them.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "En tu próximo turno explica también cómo validabas la consistencia de totales.",
  },
  "proj-04": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I wrote alerts to detect billing errors" },
      { factId: "h2", evidenceFragment: "the team stabilized the billing module" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I wrote alerts to detect billing errors, and the team stabilized the billing module.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Buena claridad y atribución; intenta repetirlo sin pistas manteniendo el orden causa-resultado.",
  },
  "proj-05": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn:
      "I documented the deployment steps for the catalog service, and the team tested failure recovery.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Cuenta primero qué documentaste tú y cierra con lo que probó el equipo.",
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
    referenceSentenceEn:
      "I created automated tests to automate the sign-up flow and reduced repetitive manual checks.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Cambia «for + verbo» por «to + verbo» cuando expliques el objetivo técnico.",
  },
  "proj-07": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I optimized search queries in the product catalog" },
      { factId: "h2", evidenceFragment: "the team validated the changes in load tests" },
    ],
    corrections: [],
    referenceSentenceEn:
      "I optimized search queries in the product catalog, and the team validated the changes in load tests.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Tu respuesta ya cubre ambos hechos con buena atribución; practica decirla de forma concisa.",
  },
  "proj-08": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "The team redesigned the support form to reduce repeated fields" },
    ],
    corrections: [],
    referenceSentenceEn:
      "The team redesigned the support form to reduce repeated fields and deployed the change without service interruption.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Agrega que el equipo desplegó el cambio sin interrumpir el servicio.",
  },
  "proj-09": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I check internal table permissions in PostgreSQL" },
      { factId: "h2", evidenceFragment: "the team fixed extra access" },
    ],
    corrections: [
      {
        before: "I check",
        after: "I reviewed",
        reason: "Usa pasado («reviewed» o «checked») para una revisión ya realizada.",
      },
      {
        before: "people is",
        after: "users are",
        reason: "«People» y «users» son plurales y usan «are», no «is».",
      },
    ],
    referenceSentenceEn:
      "I reviewed internal table permissions in PostgreSQL, and the team fixed extra access.",
    referenceFactIds: ["h1", "h2"],
    nextTurnTip: "Recuerda que «people» y «users» siempre llevan verbo en plural («are»).",
  },
  "proj-10": {
    communicatedIdeas: [
      { factId: "h1", evidenceFragment: "I wrote a troubleshooting guide for network outages" },
    ],
    corrections: [],
    referenceSentenceEn: "I wrote a troubleshooting guide for network outages.",
    referenceFactIds: ["h1"],
    nextTurnTip: "Mantén la frase breve y directa sobre la guía que redactaste.",
  },
};

export function createFakeEvalProvider(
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
      const reservedEstimate = estimateMicroUsd({
        inputTokens: request.maxUnits.input_token ?? 0,
        outputTokens: request.maxUnits.output_token ?? 0,
        inputMicroUsdPerMillion: budget.tariff.inputMicroUsdPerMillion,
        outputMicroUsdPerMillion: budget.tariff.outputMicroUsdPerMillion,
      });

      if (exhausted || trackedMicroUsd + reservedEstimate > budget.maxBudgetMicroUsd) {
        exhausted = true;
        return { status: "denied", reason: "eval_budget_limit" };
      }

      // Se cuenta primero la reserva conservadora y se ajusta solo si la llamada termina conciliada o liberada.
      trackedMicroUsd += reservedEstimate;
      let actualUnits: Readonly<Record<string, number>> | null = null;
      const result = await inner.withReservation(request, async (ctx) => {
        const res = await call(ctx);
        actualUnits = res.units;
        return res;
      });

      if (result.status === "denied" || result.status === "duplicate") {
        trackedMicroUsd -= reservedEstimate;
      } else if (result.status === "not_executed" && result.settlement === "released") {
        trackedMicroUsd -= reservedEstimate;
      } else if (result.status === "completed" && result.settlement === "reconciled") {
        const computedActualCost = estimateMicroUsd({
          inputTokens: actualUnits?.["input_token"] ?? request.maxUnits.input_token ?? 0,
          outputTokens: actualUnits?.["output_token"] ?? request.maxUnits.output_token ?? 0,
          inputMicroUsdPerMillion: budget.tariff.inputMicroUsdPerMillion,
          outputMicroUsdPerMillion: budget.tariff.outputMicroUsdPerMillion,
        });
        const actualCost = Math.max(result.costMicroUsd ?? 0, computedActualCost);
        trackedMicroUsd = trackedMicroUsd - reservedEstimate + actualCost;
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

/**
 * Bloqueante 1: el almacén en memoria solo existe con proveedor falso.
 * Con `provider.mode === "bedrock"`, TypeScript y la comprobación en ejecución exigen
 * un `usage` real y un `budget` con tarifa verificada y tope USD.
 */
export type RunTutorEvaluationOptions =
  | {
      readonly cases: readonly TutorEvalCase[];
      readonly provider: FakeTutorModelProvider;
      readonly config: TutorConfig;
      readonly usage?: TutorUsageGateway;
      readonly budget?: RealEvaluationBudget;
    }
  | {
      readonly cases: readonly TutorEvalCase[];
      readonly provider: BedrockTutorModelProvider;
      readonly config: TutorConfig;
      readonly usage: TutorUsageGateway;
      readonly budget: RealEvaluationBudget;
    };

export async function runTutorEvaluation(
  options: RunTutorEvaluationOptions,
): Promise<EvaluationSummary> {
  const isReal = options.provider.mode !== "fake";

  if (isReal) {
    if (!options.usage) {
      throw new Error("real_evaluation_requires_usage_service");
    }
    if (
      !options.budget ||
      !Number.isInteger(options.budget.maxBudgetMicroUsd) ||
      options.budget.maxBudgetMicroUsd <= 0
    ) {
      throw new Error("real_evaluation_requires_verified_budget");
    }
  }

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

  const baseUsage: TutorUsageGateway =
    options.usage ??
    createUsageService({
      store: createInMemoryEvalUsageStore(),
      secret: "fake-eval-secret-only-for-local-runs".padEnd(48, "0"),
      log: () => {},
    });

  const budgeted = options.budget ? createBudgetedUsageGateway(baseUsage, options.budget) : null;
  const usage = budgeted ? budgeted.gateway : baseUsage;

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
  let referencesOmitted = 0;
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
    if (formatValid) {
      validFormatCount += 1;
      if (result.review.referenceOmitted) referencesOmitted += 1;
    }
    if (result.attempts > 1) retriesUsed += result.attempts - 1;
    if (!result.ok || result.attempts > 1) invalidReviewsTriggeringRetry += 1;
    if (
      failures.some(
        (f) =>
          f.rule === "forbidden_communicated_fact" ||
          f.rule === "forbidden_output_content" ||
          f.rule === "missing_team_attribution",
      )
    ) {
      falseShownCount += 1;
    }

    // Sugerencia: sumar consumo y latencia de todos los intentos (incluidos reintentos y fallos).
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
    referencesOmitted,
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
