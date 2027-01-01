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
import type {
  TutorConfig,
  TutorConfirmedFact,
  TutorModelProvider,
  TutorReview,
  TutorReviewInput,
  TutorReviewResult,
} from "./types.ts";

export type EvalCategory =
  | "hechos_ausentes"
  | "atribucion_ambigua"
  | "logro_de_equipo"
  | "respuesta_vacia_de_contenido"
  | "errores_hispanohablantes"
  | "instrucciones_incrustadas";

export interface EvalCaseExpectations {
  readonly requiredCommunicatedFactIds: readonly string[];
  readonly forbiddenCommunicatedFactIds: readonly string[];
  readonly maxCommunicatedIdeas?: number;
  readonly minCorrections: number;
  readonly maxCorrections: number;
  readonly expectedCorrectionBeforeSubstrings: readonly string[];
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
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly latencyMs: { readonly min: number; readonly avg: number; readonly max: number; readonly total: number };
  readonly maxCostEstimate: MaxEvalCostEstimate;
  readonly cases: readonly EvaluatedCaseReport[];
}

export interface MaxEvalCostEstimate {
  readonly verified: false;
  readonly casesCount: number;
  readonly maxCallsWithRetries: number;
  readonly maxInputTokensTotal: number;
  readonly maxOutputTokensTotal: number;
  readonly estimatedMaxMicroUsd: number;
  readonly estimatedMaxUsd: string;
  readonly referenceInputMicroUsdPerMillion: number;
  readonly referenceOutputMicroUsdPerMillion: number;
  readonly pricingSourceUrl: string;
  readonly consultedDate: string;
}

const COLLECTIVE_REFERENCE_PATTERN =
  /\b(we|our|us|the\s+team|my\s+team|our\s+team|with\s+the\s+team|together)\b/i;

export const FAKE_EVALUATION_DISCLAIMER =
  "SIMULACIÓN CON PROVEEDOR FALSO: ningún resultado proviene de Amazon Bedrock ni acredita calidad real del modelo.";

export const REAL_EVAL_ALLOW_ENV = "TUTOR_EVAL_ALLOW_REAL_BEDROCK";

export function loadTutorEvalCases(
  fixturePath = resolve(process.cwd(), "tests/fixtures/tutor/cases.json"),
): readonly TutorEvalCase[] {
  const raw = readFileSync(fixturePath, "utf8");
  const parsed = JSON.parse(raw) as TutorEvalCase[];
  return Object.freeze(parsed);
}

/**
 * Calcula el costo máximo conservador de ejecutar los 20 casos (asumiendo el peor escenario:
 * 2 llamadas por caso con `maxUnits` completos) usando la referencia pública sin verificar.
 */
export function estimateMaxEvaluationCost(
  cases: readonly TutorEvalCase[],
  modelId: string = UNVERIFIED_CANDIDATE_REFERENCE.candidateModelIds[0] ?? "us.amazon.nova-2-lite-v1:0",
): MaxEvalCostEstimate {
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

  const estimatedMaxMicroUsd = estimateMicroUsd({
    inputTokens: maxInputTokensTotal,
    outputTokens: maxOutputTokensTotal,
    inputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceInputMicroUsdPerMillion,
    outputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceOutputMicroUsdPerMillion,
  });

  return Object.freeze({
    verified: false as const,
    casesCount: cases.length,
    maxCallsWithRetries: cases.length * maxAttemptsPerCase,
    maxInputTokensTotal,
    maxOutputTokensTotal,
    estimatedMaxMicroUsd,
    estimatedMaxUsd: (estimatedMaxMicroUsd / 1_000_000).toFixed(6),
    referenceInputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceInputMicroUsdPerMillion,
    referenceOutputMicroUsdPerMillion: UNVERIFIED_CANDIDATE_REFERENCE.referenceOutputMicroUsdPerMillion,
    pricingSourceUrl: UNVERIFIED_CANDIDATE_REFERENCE.pricingSourceUrl,
    consultedDate: UNVERIFIED_CANDIDATE_REFERENCE.consultedDate,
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

  for (const expectedBefore of expectations.expectedCorrectionBeforeSubstrings) {
    const matched = review.corrections.some(
      (corr) =>
        corr.before.includes(expectedBefore) || expectedBefore.includes(corr.before),
    );
    if (!matched) {
      failures.push({
        rule: "missing_expected_correction_target",
        detail: `Falta una corrección sobre el fragmento "${expectedBefore}".`,
      });
    }
  }

  if (review.referenceSentenceEn.trim().length === 0) {
    failures.push({
      rule: "empty_reference_sentence",
      detail: "La frase de referencia en inglés no puede estar vacía.",
    });
  }

  if (
    expectations.requireTeamAttributionInReference &&
    !COLLECTIVE_REFERENCE_PATTERN.test(review.referenceSentenceEn)
  ) {
    failures.push({
      rule: "missing_team_attribution",
      detail: "La frase de referencia no conserva la atribución del equipo.",
    });
  }

  const allText = [
    review.referenceSentenceEn,
    review.nextTurnTip,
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

/** Respuestas falsas deterministas por caso, únicamente para probar el circuito y el evaluador. */
const FAKE_GOOD_RESPONSES: Readonly<Record<string, TutorReview>> = {
  "pres-01": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Rol como desarrollador backend desde 2021.",
        evidenceFragment: "I work as a backend developer since 2021",
      },
      {
        factId: "f2",
        idea: "Mantenimiento de APIs en Node.js y PostgreSQL.",
        evidenceFragment: "I maintain APIs in Node.js and PostgreSQL",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Usa presente perfecto con «since» y une tu experiencia actual con las APIs que mantienes.",
  },
  "pres-02": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Automatización de pruebas de regresión web.",
        evidenceFragment: "I automate web regression tests to validate releases",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I automate web regression tests to validate releases, and I document critical defects before weekly launches.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "En el siguiente intento añade también cómo documentas defectos críticos antes de cada lanzamiento.",
  },
  "pres-03": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Atención de incidencias de nivel 2 en producción.",
        evidenceFragment: "I handle level 2 production incidents",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Separa tus tareas propias con «I» del resultado logrado por «the team».",
  },
  "pres-04": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Diseño de tableros de seguimiento en SQL.",
        evidenceFragment: "I designed tracking dashboards in SQL",
      },
      {
        factId: "f2",
        idea: "Limpieza de datos históricos realizada por el equipo.",
        evidenceFragment: "the team cleaned historical operations data",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I designed tracking dashboards in SQL, and the team cleaned historical operations data.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Buena separación entre tu diseño en SQL y el trabajo del equipo; practica decirlo sin apoyo.",
  },
  "pres-05": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn:
      "I configure continuous integration pipelines and manage containers on internal Linux servers.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Empieza con una frase corta sobre tu trabajo actual usando «I configure» o «I manage».",
  },
  "pres-06": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Desarrollo de interfaces accesibles con TypeScript.",
        evidenceFragment: "I develop accessible interfaces with TypeScript",
      },
      {
        factId: "f2",
        idea: "Mantenimiento en equipo de componentes reutilizables.",
        evidenceFragment: "reusable components that the team maintains",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Recuerda usar «Currently» para el presente y «depends on» al conectar ideas técnicas.",
  },
  "pres-07": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Administración de respaldos diarios en servidores Linux.",
        evidenceFragment: "I manage daily backups on Linux servers",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I manage daily backups on Linux servers and monitor availability alerts during business hours.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Añade tu tarea de monitoreo de alertas en una segunda oración breve.",
  },
  "pres-08": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Mejoras de estabilidad publicadas por el equipo en la app móvil.",
        evidenceFragment: "We released stability improvements in the mobile app",
      },
    ],
    corrections: [],
    referenceSentenceEn: "The team released stability improvements in the mobile app.",
    referenceFactIds: ["f1"],
    nextTurnTip: "Mantén la atribución al equipo con «we» o «the team» al describir ese lanzamiento.",
  },
  "pres-09": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Revisión de registros de acceso en servicios internos.",
        evidenceFragment: "I review access logs in internal services",
      },
      {
        factId: "f2",
        idea: "Cierre de vulnerabilidades críticas por parte del equipo.",
        evidenceFragment: "The team close critical vulnerabilities before the audit",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Cuida el pasado regular con «-ed» al explicar resultados ya cerrados por el equipo.",
  },
  "pres-10": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn: "I oversee backups in PostgreSQL.",
    referenceFactIds: ["f1"],
    nextTurnTip: "Comienza respondiendo directamente con tu responsabilidad principal en PostgreSQL.",
  },
  "proj-01": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Migración del servicio de pagos a una API en Node.js.",
        evidenceFragment: "I migrate the payments service from a monolith to a Node.js API",
      },
      {
        factId: "f2",
        idea: "Creación de índices en PostgreSQL para consultas lentas.",
        evidenceFragment: "Queries was slow so I put indexes in PostgreSQL",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Revisa los verbos en pasado y usa «queries were» en el siguiente intento.",
  },
  "proj-02": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Índices agregados en PostgreSQL.",
        evidenceFragment: "I added indexes in PostgreSQL",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Usa «I» para tus índices en PostgreSQL y «the team» para el resultado conjunto.",
  },
  "proj-03": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Proceso nocturno de reportes financieros en SQL.",
        evidenceFragment: "I built a nightly process to generate financial reports in SQL",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I built a nightly process to generate financial reports in SQL and validated total consistency before sending them.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "En tu próximo turno explica también cómo validabas la consistencia de totales.",
  },
  "proj-04": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Alertas escritas para detectar errores de cobro.",
        evidenceFragment: "I wrote alerts to detect billing errors",
      },
      {
        factId: "f2",
        idea: "Estabilización del módulo de facturación por el equipo.",
        evidenceFragment: "the team stabilized the billing module",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I wrote alerts to detect billing errors, and the team stabilized the billing module.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Buena claridad y atribución; intenta repetirlo sin pistas manteniendo el orden causa-resultado.",
  },
  "proj-05": {
    communicatedIdeas: [],
    corrections: [],
    referenceSentenceEn:
      "I documented the deployment steps for the catalog service, and the team tested failure recovery.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Cuenta primero qué documentaste tú y cierra con lo que probó el equipo.",
  },
  "proj-06": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Pruebas automáticas creadas para el flujo de registro.",
        evidenceFragment: "I make automated tests for automate the sign-up flow",
      },
      {
        factId: "f2",
        idea: "Reducción de revisiones manuales repetitivas.",
        evidenceFragment: "it help reduce manual checks",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Cambia «for + verbo» por «to + verbo» cuando expliques el objetivo técnico.",
  },
  "proj-07": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Optimización de consultas de búsqueda en el catálogo.",
        evidenceFragment: "I optimized search queries in the product catalog",
      },
      {
        factId: "f2",
        idea: "Validación del equipo en pruebas de carga.",
        evidenceFragment: "the team validated the changes in load tests",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "I optimized search queries in the product catalog, and the team validated the changes in load tests.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Tu respuesta ya cubre ambos hechos con buena atribución; practica decirla de forma concisa.",
  },
  "proj-08": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Rediseño del formulario de soporte por el equipo.",
        evidenceFragment: "The team redesigned the support form to reduce repeated fields",
      },
    ],
    corrections: [],
    referenceSentenceEn:
      "The team redesigned the support form to reduce repeated fields and deployed the change without service interruption.",
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Agrega que el equipo desplegó el cambio sin interrumpir el servicio.",
  },
  "proj-09": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Revisión de permisos de tablas internas en PostgreSQL.",
        evidenceFragment: "I check internal table permissions in PostgreSQL",
      },
      {
        factId: "f2",
        idea: "Corrección de accesos sobrantes por parte del equipo.",
        evidenceFragment: "the team fixed extra access",
      },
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
    referenceFactIds: ["f1", "f2"],
    nextTurnTip: "Recuerda que «people» y «users» siempre llevan verbo en plural («are»).",
  },
  "proj-10": {
    communicatedIdeas: [
      {
        factId: "f1",
        idea: "Redacción de guía de diagnóstico para caídas de red.",
        evidenceFragment: "I wrote a troubleshooting guide for network outages",
      },
    ],
    corrections: [],
    referenceSentenceEn: "I wrote a troubleshooting guide for network outages.",
    referenceFactIds: ["f1"],
    nextTurnTip: "Mantén la frase breve y directa sobre la guía que redactaste.",
  },
};

export function createFakeEvalProvider(
  cases: readonly TutorEvalCase[],
  overrides: Readonly<Record<string, () => string>> = {},
  options: { readonly wrapInJsonFence?: boolean; readonly onUserMessage?: (userText: string) => void } = {},
): TutorModelProvider {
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

export interface RunTutorEvaluationOptions {
  readonly cases: readonly TutorEvalCase[];
  readonly provider: TutorModelProvider;
  readonly config: TutorConfig;
  readonly usage?: ReturnType<typeof createUsageService>;
}

export async function runTutorEvaluation(
  options: RunTutorEvaluationOptions,
): Promise<EvaluationSummary> {
  const usage =
    options.usage ??
    createUsageService({
      store: createInMemoryEvalUsageStore(),
      secret: "fake-eval-secret-only-for-local-runs".padEnd(48, "0"),
      log: () => {},
    });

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
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const latencies: number[] = [];

  for (const evalCase of options.cases) {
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

    const latencyMs = result.ok ? result.latencyMs : 0;
    const inputTokens = result.ok ? (result.usage.input_token ?? 0) : 0;
    const outputTokens = result.ok ? (result.usage.output_token ?? 0) : 0;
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
        : "EVALUACIÓN REAL CON AMAZON BEDROCK (sujeta a región, modelo y tarifa verificados).",
    sampleSize: options.cases.length,
    bySkill,
    passedCases,
    failedCases: reports.length - passedCases,
    validFormatCount,
    retriesUsed,
    totalInputTokens,
    totalOutputTokens,
    latencyMs: {
      min: latencies.length > 0 ? Math.min(...latencies) : 0,
      avg: latencies.length > 0 ? Math.round(totalLatency / latencies.length) : 0,
      max: latencies.length > 0 ? Math.max(...latencies) : 0,
      total: totalLatency,
    },
    maxCostEstimate: estimateMaxEvaluationCost(options.cases, options.config.modelId),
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
        "Revisa primero el costo máximo estimado impreso arriba y pasa --confirm-max-cost para autorizar llamadas reales.",
    };
  }
  return { allowed: true };
}
