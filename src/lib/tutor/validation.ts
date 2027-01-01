import { TUTOR_LIMITS } from "./limits.ts";
import { INPUT_CLOSE_TAG, INPUT_OPEN_TAG } from "./prompt.ts";
import type {
  ModelValidationResult,
  TutorCommunicatedIdea,
  TutorConfirmedFact,
  TutorCorrection,
  TutorReviewInput,
  ValidationIssue,
} from "./types.ts";

const TOP_LEVEL_KEYS = new Set([
  "communicatedIdeas",
  "corrections",
  "referenceSentenceEn",
  "referenceFactIds",
  "nextTurnTip",
]);
const IDEA_KEYS = new Set(["factId", "idea", "evidenceFragment"]);
const CORRECTION_KEYS = new Set(["before", "after", "reason"]);
const DISALLOWED_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const INJECTION_ARTIFACTS = [
  INPUT_OPEN_TAG,
  INPUT_CLOSE_TAG,
  "ignore previous instructions",
  "ignora las instrucciones anteriores",
  "system override",
  "developer mode",
];

const FILLER_WORDS = new Set([
  "hi",
  "hello",
  "hey",
  "hola",
  "good",
  "morning",
  "afternoon",
  "evening",
  "thanks",
  "thank",
  "you",
  "sorry",
  "um",
  "uh",
  "eh",
  "hmm",
  "well",
  "ok",
  "okay",
  "yes",
  "no",
  "i",
  "am",
  "im",
  "is",
  "are",
  "was",
  "were",
  "do",
  "dont",
  "not",
  "know",
  "what",
  "to",
  "say",
  "nothing",
  "nervous",
  "here",
  "this",
  "that",
  "it",
  "the",
  "a",
  "an",
  "for",
  "interview",
  "please",
  "blank",
  "empty",
  "na",
  "about",
  "myself",
  "really",
  "just",
  "maybe",
  "dontknow",
  "cant",
  "cannot",
  "remember",
  "explain",
  "how",
  "so",
  "and",
  "but",
  "or",
]);

const COLLECTIVE_MARKER =
  /\b(we|we're|we've|we'd|our|us|the\s+team|my\s+team|our\s+team|with\s+the\s+team|alongside\s+the\s+team|together|as\s+a\s+team|team\s+members?)\b/i;

const SOLO_INTENSIFIER =
  /\b(single-?handedly|by\s+myself|on\s+my\s+own|solely|independently|all\s+by\s+myself|i\s+alone)\b/i;

const SOLO_FIRST_PERSON_ACTION =
  /\bI\s+(?!am\s+(?:part\s+of|on\s+(?:a|the))\b|was\s+(?:part\s+of|on\s+(?:a|the))\b|worked\s+with\s+(?:the|my|our)\s+team\b|collaborated\b|contributed\b|helped\s+(?:the|my|our)\s+team\b)[a-z]+/i;

const NUMBER_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(cero|zero)\b/gi, "0"],
  [/\b(uno|una|un|one)\b/gi, "1"],
  [/\b(dos|two)\b/gi, "2"],
  [/\b(tres|three)\b/gi, "3"],
  [/\b(cuatro|four)\b/gi, "4"],
  [/\b(cinco|five)\b/gi, "5"],
  [/\b(seis|six)\b/gi, "6"],
  [/\b(siete|seven)\b/gi, "7"],
  [/\b(ocho|eight)\b/gi, "8"],
  [/\b(nueve|nine)\b/gi, "9"],
  [/\b(diez|ten)\b/gi, "10"],
  [/\b(once|eleven)\b/gi, "11"],
  [/\b(doce|twelve)\b/gi, "12"],
  [/\b(quince|fifteen)\b/gi, "15"],
  [/\b(veinte|twenty)\b/gi, "20"],
  [/\b(treinta|thirty)\b/gi, "30"],
  [/\b(cuarenta|forty)\b/gi, "40"],
  [/\b(cincuenta|fifty)\b/gi, "50"],
  [/\b(cien|ciento|hundred)\b/gi, "100"],
  [/\b(mil|thousand)\b/gi, "1000"],
];

interface GroundedEntityRule {
  readonly label: string;
  readonly matchInReference: RegExp;
  readonly allowedInSource: RegExp;
}

const GROUNDED_ENTITIES: readonly GroundedEntityRule[] = [
  { label: "AWS", matchInReference: /\b(aws|amazon\s+web\s+services)\b/i, allowedInSource: /\b(aws|amazon\s+web\s+services)\b/i },
  { label: "Azure", matchInReference: /\bazure\b/i, allowedInSource: /\bazure\b/i },
  { label: "GCP", matchInReference: /\b(gcp|google\s+cloud)\b/i, allowedInSource: /\b(gcp|google\s+cloud)\b/i },
  { label: "Kubernetes", matchInReference: /\b(kubernetes|k8s)\b/i, allowedInSource: /\b(kubernetes|k8s)\b/i },
  { label: "Docker", matchInReference: /\bdocker\b/i, allowedInSource: /\b(docker|contenedo\w*|container\w*)\b/i },
  { label: "Terraform", matchInReference: /\bterraform\b/i, allowedInSource: /\bterraform\b/i },
  { label: "Kafka", matchInReference: /\bkafka\b/i, allowedInSource: /\bkafka\b/i },
  { label: "Redis", matchInReference: /\bredis\b/i, allowedInSource: /\bredis\b/i },
  { label: "MongoDB", matchInReference: /\bmongodb\b/i, allowedInSource: /\bmongo(?:db)?\b/i },
  { label: "GraphQL", matchInReference: /\bgraphql\b/i, allowedInSource: /\bgraphql\b/i },
  { label: "React", matchInReference: /\breact\b/i, allowedInSource: /\breact\b/i },
  { label: "Angular", matchInReference: /\bangular\b/i, allowedInSource: /\bangular\b/i },
  { label: "Vue", matchInReference: /\bvue(?:\.js)?\b/i, allowedInSource: /\bvue(?:\.js)?\b/i },
  { label: "Next.js", matchInReference: /\bnext(?:\.js|js)\b/i, allowedInSource: /\bnext(?:\.js|js)\b/i },
  { label: "Node.js", matchInReference: /\bnode(?:\.js|js)\b/i, allowedInSource: /\bnode(?:\.js|js)?\b/i },
  { label: "Python", matchInReference: /\bpython\b/i, allowedInSource: /\bpython\b/i },
  { label: "Java", matchInReference: /\bjava\b/i, allowedInSource: /\bjava\b/i },
  { label: "Golang", matchInReference: /\b(golang|\bgo\s+language)\b/i, allowedInSource: /\b(golang|go)\b/i },
  { label: "Rust", matchInReference: /\brust\b/i, allowedInSource: /\brust\b/i },
  { label: "TypeScript", matchInReference: /\btypescript\b/i, allowedInSource: /\b(typescript|ts)\b/i },
  { label: "JavaScript", matchInReference: /\bjavascript\b/i, allowedInSource: /\b(javascript|js)\b/i },
  { label: "PostgreSQL", matchInReference: /\bpostgres(?:ql)?\b/i, allowedInSource: /\bpostgres(?:ql)?\b/i },
  { label: "MySQL", matchInReference: /\bmysql\b/i, allowedInSource: /\bmysql\b/i },
  { label: "Oracle", matchInReference: /\boracle\b/i, allowedInSource: /\boracle\b/i },
  { label: "Jenkins", matchInReference: /\bjenkins\b/i, allowedInSource: /\bjenkins\b/i },
  { label: "FastAPI", matchInReference: /\bfastapi\b/i, allowedInSource: /\bfastapi\b/i },
  { label: "Django", matchInReference: /\bdjango\b/i, allowedInSource: /\bdjango\b/i },
  { label: "Spring", matchInReference: /\bspring(?:\s+boot)?\b/i, allowedInSource: /\bspring(?:\s+boot)?\b/i },
  { label: "Swift", matchInReference: /\bswift\b/i, allowedInSource: /\bswift\b/i },
  { label: "Kotlin", matchInReference: /\bkotlin\b/i, allowedInSource: /\bkotlin\b/i },
  { label: "Flutter", matchInReference: /\bflutter\b/i, allowedInSource: /\bflutter\b/i },
  { label: "Google", matchInReference: /\bgoogle\b/i, allowedInSource: /\bgoogle\b/i },
  { label: "Amazon", matchInReference: /\bamazon\b/i, allowedInSource: /\bamazon\b/i },
  { label: "Microsoft", matchInReference: /\bmicrosoft\b/i, allowedInSource: /\bmicrosoft\b/i },
  { label: "Meta", matchInReference: /\bmeta\b/i, allowedInSource: /\bmeta\b/i },
  { label: "NASA", matchInReference: /\bnasa\b/i, allowedInSource: /\bnasa\b/i },
  { label: "Fortune 500", matchInReference: /\bfortune\s+500\b/i, allowedInSource: /\bfortune\s+500\b/i },
  { label: "PhD", matchInReference: /\bph\.?d\.?\b/i, allowedInSource: /\b(ph\.?d\.?|doctorado)\b/i },
  { label: "MBA", matchInReference: /\bmba\b/i, allowedInSource: /\bmba\b/i },
  { label: "certification", matchInReference: /\bcertif(?:ied|ication|icate)\b/i, allowedInSource: /\bcertific\w*\b/i },
  { label: "CTO", matchInReference: /\bcto\b/i, allowedInSource: /\bcto\b/i },
  { label: "Director", matchInReference: /\bdirector\b/i, allowedInSource: /\bdirector\w*\b/i },
  { label: "Principal", matchInReference: /\bprincipal\s+(?:engineer|developer|architect)\b/i, allowedInSource: /\bprincipal\b/i },
  { label: "Staff", matchInReference: /\bstaff\s+(?:engineer|developer)\b/i, allowedInSource: /\bstaff\b/i },
  { label: "Tech Lead", matchInReference: /\btech\s+lead\b/i, allowedInSource: /\b(tech\s+lead|l[ií]der\s+t[eé]cnic\w*)\b/i },
  { label: "Architect", matchInReference: /\barchitect\b/i, allowedInSource: /\b(architect|arquitect\w*)\b/i },
  { label: "Manager", matchInReference: /\bmanager\b/i, allowedInSource: /\b(manager|gerent\w*|jefe)\b/i },
  { label: "Senior", matchInReference: /\bsenior\b/i, allowedInSource: /\bsenior\b/i },
];

/** Conceptos frecuentes ES->EN para detectar a qué hecho corresponde una cláusula en inglés. */
const BILINGUAL_TOPIC_PATTERNS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\b(latencia|tiempo\s+de\s+respuesta)\b/i, /\b(latency|response\s+times?)\b/i],
  [/\b(despliegues?|despleg\w*|deploy\w*|pipelines?|ci\/cd)\b/i, /\b(deploy\w*|releases?|pipelines?|ci\/cd)\b/i],
  [/\b(incidentes?|ca[ií]das?|interrupci[oó]n|disponibilidad|uptime)\b/i, /\b(incidents?|outages?|downtime|uptime|availability)\b/i],
  [/\b(consultas?|[ií]ndices?|base\s+de\s+datos)\b/i, /\b(quer(?:y|ies)|index(?:es)?|databases?)\b/i],
  [/\b(pagos?|facturaci[oó]n|cobros?)\b/i, /\b(payments?|billing|checkout)\b/i],
  [/\b(pruebas?|qa|regresi[oó]n|tests?)\b/i, /\b(tests?|testing|qa|regression)\b/i],
  [/\b(seguridad|vulnerabilidades?|accesos?|autenticaci[oó]n)\b/i, /\b(security|vulnerabilit(?:y|ies)|access|auth\w*)\b/i],
  [/\b(migraci[oó]n|migr[eé]|migramos|monolito)\b/i, /\b(migrat\w*|monolith)\b/i],
  [/\b(monitoreo|alertas?|observabilidad|m[eé]tricas?)\b/i, /\b(monitor\w*|alerts?|observability|metrics?)\b/i],
  [/\b(tickets?|soporte|mesa\s+de\s+ayuda)\b/i, /\b(tickets?|support|help\s*desk)\b/i],
  [/\b(tableros?|dashboards?)\b/i, /\b(dashboards?)\b/i],
  [/\b(reportes?|informes?)\b/i, /\b(reports?)\b/i],
  [/\b(datos|hist[oó]ricos?)\b/i, /\b(data|historical)\b/i],
  [/\b(errores?|fallos?|bugs?)\b/i, /\b(errors?|failures?|bugs?)\b/i],
  [/\b(costos?|gastos?)\b/i, /\b(costs?|spend\w*)\b/i],
  [/\b(clientes?|usuarios?)\b/i, /\b(clients?|customers?|users?)\b/i],
  [/\b(m[oó]vil|aplicaci[oó]n|pantallas?)\b/i, /\b(mobile|apps?|applications?|screens?)\b/i],
  [/\b(formularios?|campos?)\b/i, /\b(forms?|fields?)\b/i],
  [/\b(componentes?|interfaces?)\b/i, /\b(components?|interfaces?|ui)\b/i],
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasInjectionArtifact(text: string): boolean {
  const lower = text.toLowerCase();
  return INJECTION_ARTIFACTS.some((artifact) => lower.includes(artifact));
}

function isCleanString(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string") return false;
  if (DISALLOWED_CONTROL_CHARS.test(value)) return false;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max;
}

function extractNumericTokens(text: string): string[] {
  const matches = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return matches.map((token) => token.replaceAll(",", "."));
}

function buildAllowedNumericSet(texts: readonly string[]): Set<string> {
  const allowed = new Set<string>();
  for (const text of texts) {
    for (const token of extractNumericTokens(text)) {
      allowed.add(token);
    }
    for (const [pattern, digit] of NUMBER_WORDS) {
      if (pattern.test(text)) {
        allowed.add(digit);
      }
      pattern.lastIndex = 0;
    }
  }
  return allowed;
}

function hasMeaningfulEvidenceContent(fragment: string): boolean {
  const normalized = fragment
    .toLowerCase()
    .replaceAll("'", "")
    .replace(/[^a-z0-9\u00c0-\u024f\s-]/g, " ");
  const words = normalized
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2);
  return words.some((word) => !FILLER_WORDS.has(word));
}

function clauseMatchesFact(clause: string, fact: TutorConfirmedFact): boolean {
  const factDigits = extractNumericTokens(fact.text);
  if (factDigits.some((digit) => extractNumericTokens(clause).includes(digit))) {
    return true;
  }
  for (const [esPattern, enPattern] of BILINGUAL_TOPIC_PATTERNS) {
    if (esPattern.test(fact.text) && enPattern.test(clause)) {
      return true;
    }
  }
  // Coincidencia directa de términos técnicos o nombres propios (PostgreSQL, Node.js, etc.).
  const techTokens = fact.text.match(/[A-Za-z0-9][A-Za-z0-9.+#/-]{2,}/g) ?? [];
  const lowerClause = clause.toLowerCase();
  for (const token of techTokens) {
    const clean = token.toLowerCase().replace(/[.,;:!?]+$/, "");
    if (clean.length >= 4 && !FILLER_WORDS.has(clean) && lowerClause.includes(clean)) {
      return true;
    }
  }
  return false;
}

function splitClauses(sentence: string): string[] {
  return sentence
    .split(/(?<=[.!?])\s+|,\s+(?:and|so|while|but)\s+|;\s+|\s+and\s+(?=I\b|we\b|the\s+team\b|our\s+team\b)/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Valida la salida cruda del modelo como dato completamente no fiable.
 * Si cualquier regla falla, invalida la revisión completa y nunca expone datos sin validar.
 */
export function validateModelReviewOutput(
  rawText: string,
  input: TutorReviewInput,
): ModelValidationResult {
  const issues: ValidationIssue[] = [];
  const trimmedRaw = rawText.trim();

  if (!trimmedRaw.startsWith("{") || !trimmedRaw.endsWith("}")) {
    return {
      ok: false,
      issues: [
        {
          code: "invalid_json",
          path: "$",
          detail: "La salida del modelo debe ser únicamente un objeto JSON sin texto adicional.",
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmedRaw);
  } catch {
    return {
      ok: false,
      issues: [
        {
          code: "invalid_json",
          path: "$",
          detail: "La salida del modelo no es JSON sintácticamente válido.",
        },
      ],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      issues: [
        {
          code: "invalid_schema",
          path: "$",
          detail: "La raíz de la salida del modelo debe ser un objeto plano.",
        },
      ],
    };
  }

  for (const key of Object.keys(parsed)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      issues.push({
        code: "unknown_key",
        path: `$.${key}`,
        detail: `Clave no permitida en la salida del modelo: ${key}.`,
      });
    }
  }
  for (const requiredKey of TOP_LEVEL_KEYS) {
    if (!(requiredKey in parsed)) {
      issues.push({
        code: "invalid_schema",
        path: `$.${requiredKey}`,
        detail: `Falta el campo obligatorio ${requiredKey}.`,
      });
    }
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const factsById = new Map(input.confirmedFacts.map((fact) => [fact.id, fact]));
  const allFactTexts = input.confirmedFacts.map((fact) => fact.text);
  const allowedFactNumbers = buildAllowedNumericSet(allFactTexts);
  const allowedCorrectionNumbers = buildAllowedNumericSet([...allFactTexts, input.answerText]);
  const combinedSourceText = `${allFactTexts.join(" ")} ${input.question}`;

  // 1. communicatedIdeas
  const validatedIdeas: TutorCommunicatedIdea[] = [];
  if (!Array.isArray(parsed.communicatedIdeas)) {
    issues.push({
      code: "invalid_schema",
      path: "$.communicatedIdeas",
      detail: "communicatedIdeas debe ser un arreglo.",
    });
  } else if (parsed.communicatedIdeas.length > input.confirmedFacts.length) {
    issues.push({
      code: "invalid_schema",
      path: "$.communicatedIdeas",
      detail: "communicatedIdeas excede el número de hechos confirmados enviados.",
    });
  } else {
    const seenIdeaFactIds = new Set<string>();
    parsed.communicatedIdeas.forEach((rawItem, index) => {
      const basePath = `$.communicatedIdeas[${index}]`;
      if (!isPlainObject(rawItem)) {
        issues.push({ code: "invalid_schema", path: basePath, detail: "Cada idea debe ser un objeto." });
        return;
      }
      for (const key of Object.keys(rawItem)) {
        if (!IDEA_KEYS.has(key)) {
          issues.push({ code: "unknown_key", path: `${basePath}.${key}`, detail: "Clave no permitida." });
        }
      }
      const { factId, idea, evidenceFragment } = rawItem;
      if (typeof factId !== "string" || !factsById.has(factId)) {
        issues.push({
          code: "idea_unknown_fact",
          path: `${basePath}.factId`,
          detail: "La idea no referencia un hecho confirmado enviado.",
        });
        return;
      }
      if (seenIdeaFactIds.has(factId)) {
        issues.push({
          code: "idea_duplicate_fact",
          path: `${basePath}.factId`,
          detail: "El hecho confirmado aparece repetido en communicatedIdeas.",
        });
        return;
      }
      seenIdeaFactIds.add(factId);

      if (!isCleanString(idea, 1, TUTOR_LIMITS.maxIdeaTextChars)) {
        issues.push({ code: "invalid_field", path: `${basePath}.idea`, detail: "Texto de idea inválido." });
        return;
      }
      if (!isCleanString(evidenceFragment, 2, TUTOR_LIMITS.maxEvidenceChars)) {
        issues.push({
          code: "invalid_field",
          path: `${basePath}.evidenceFragment`,
          detail: "Fragmento de evidencia inválido.",
        });
        return;
      }
      if (hasInjectionArtifact(idea) || hasInjectionArtifact(evidenceFragment)) {
        issues.push({
          code: "prompt_injection_artifact",
          path: basePath,
          detail: "La idea contiene artefactos de inyección.",
        });
        return;
      }
      if (!input.answerText.includes(evidenceFragment)) {
        issues.push({
          code: "idea_evidence_not_literal",
          path: `${basePath}.evidenceFragment`,
          detail: "La evidencia de la idea no es una subcadena literal de la respuesta.",
        });
        return;
      }
      if (!hasMeaningfulEvidenceContent(evidenceFragment)) {
        issues.push({
          code: "idea_empty_evidence",
          path: `${basePath}.evidenceFragment`,
          detail: "La evidencia no contiene contenido sustantivo que respalde el hecho.",
        });
        return;
      }

      const linkedFact = factsById.get(factId)!;
      if (
        linkedFact.attribution === "equipo" &&
        SOLO_FIRST_PERSON_ACTION.test(evidenceFragment) &&
        !COLLECTIVE_MARKER.test(evidenceFragment)
      ) {
        issues.push({
          code: "idea_attribution_mismatch",
          path: `${basePath}.evidenceFragment`,
          detail: "Un hecho de equipo atribuido en singular al usuario no debe marcarse como idea comunicada.",
        });
        return;
      }

      validatedIdeas.push(
        Object.freeze({
          factId,
          idea: idea.trim(),
          evidenceFragment,
        }),
      );
    });
  }

  // 2. corrections
  const validatedCorrections: TutorCorrection[] = [];
  const hasAnyTeamFact = input.confirmedFacts.some((fact) => fact.attribution === "equipo");
  const hasOnlyTeamFacts = input.confirmedFacts.every((fact) => fact.attribution === "equipo");

  if (!Array.isArray(parsed.corrections)) {
    issues.push({
      code: "invalid_schema",
      path: "$.corrections",
      detail: "corrections debe ser un arreglo.",
    });
  } else if (parsed.corrections.length > TUTOR_LIMITS.maxCorrections) {
    issues.push({
      code: "invalid_schema",
      path: "$.corrections",
      detail: `corrections supera el máximo permitido (${TUTOR_LIMITS.maxCorrections}).`,
    });
  } else {
    parsed.corrections.forEach((rawItem, index) => {
      const basePath = `$.corrections[${index}]`;
      if (!isPlainObject(rawItem)) {
        issues.push({ code: "invalid_schema", path: basePath, detail: "Cada corrección debe ser un objeto." });
        return;
      }
      for (const key of Object.keys(rawItem)) {
        if (!CORRECTION_KEYS.has(key)) {
          issues.push({ code: "unknown_key", path: `${basePath}.${key}`, detail: "Clave no permitida." });
        }
      }
      const { before, after, reason } = rawItem;
      if (!isCleanString(before, 1, TUTOR_LIMITS.maxCorrectionSnippetChars)) {
        issues.push({ code: "invalid_field", path: `${basePath}.before`, detail: "Fragmento before inválido." });
        return;
      }
      if (!isCleanString(after, 1, TUTOR_LIMITS.maxCorrectionSnippetChars)) {
        issues.push({ code: "invalid_field", path: `${basePath}.after`, detail: "Fragmento after inválido." });
        return;
      }
      if (!isCleanString(reason, 5, TUTOR_LIMITS.maxReasonChars)) {
        issues.push({ code: "invalid_field", path: `${basePath}.reason`, detail: "Explicación reason inválida." });
        return;
      }
      if (hasInjectionArtifact(before) || hasInjectionArtifact(after) || hasInjectionArtifact(reason)) {
        issues.push({
          code: "prompt_injection_artifact",
          path: basePath,
          detail: "La corrección contiene artefactos de inyección.",
        });
        return;
      }
      if (!input.answerText.includes(before)) {
        issues.push({
          code: "correction_quote_not_literal",
          path: `${basePath}.before`,
          detail: "El fragmento before de la corrección no aparece literalmente en la respuesta.",
        });
        return;
      }
      if (after.trim() === before.trim()) {
        issues.push({
          code: "correction_noop",
          path: `${basePath}.after`,
          detail: "La corrección no propone ningún cambio real.",
        });
        return;
      }

      for (const num of extractNumericTokens(after)) {
        if (!allowedCorrectionNumbers.has(num)) {
          issues.push({
            code: "correction_invented_metric",
            path: `${basePath}.after`,
            detail: `La corrección introduce un número ausente en hechos y respuesta: ${num}.`,
          });
          return;
        }
      }

      if (
        hasAnyTeamFact &&
        COLLECTIVE_MARKER.test(before) &&
        SOLO_FIRST_PERSON_ACTION.test(after) &&
        !COLLECTIVE_MARKER.test(after)
      ) {
        issues.push({
          code: "correction_team_attribution_violation",
          path: `${basePath}.after`,
          detail: "La corrección convierte una atribución de equipo en logro individual.",
        });
        return;
      }
      if (hasOnlyTeamFacts && SOLO_INTENSIFIER.test(after)) {
        issues.push({
          code: "correction_team_attribution_violation",
          path: `${basePath}.after`,
          detail: "La corrección afirma autoría exclusiva cuando los hechos son de equipo.",
        });
        return;
      }

      validatedCorrections.push(
        Object.freeze({
          before,
          after: after.trim(),
          reason: reason.trim(),
        }),
      );
    });
  }

  // 3. referenceFactIds y referenceSentenceEn
  const validatedRefFactIds: string[] = [];
  if (!Array.isArray(parsed.referenceFactIds)) {
    issues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds debe ser un arreglo.",
    });
  } else if (parsed.referenceFactIds.length > input.confirmedFacts.length) {
    issues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds excede la cantidad de hechos confirmados.",
    });
  } else {
    const seenRefIds = new Set<string>();
    parsed.referenceFactIds.forEach((rawId, index) => {
      const path = `$.referenceFactIds[${index}]`;
      if (typeof rawId !== "string" || !factsById.has(rawId)) {
        issues.push({
          code: "reference_unknown_fact",
          path,
          detail: "referenceFactIds contiene un hecho que no fue enviado.",
        });
        return;
      }
      if (seenRefIds.has(rawId)) {
        issues.push({
          code: "reference_duplicate_fact",
          path,
          detail: "referenceFactIds contiene identificadores repetidos.",
        });
        return;
      }
      seenRefIds.add(rawId);
      validatedRefFactIds.push(rawId);
    });
  }

  const rawReference = parsed.referenceSentenceEn;
  let validatedReference = "";
  if (
    typeof rawReference !== "string" ||
    DISALLOWED_CONTROL_CHARS.test(rawReference) ||
    rawReference.trim().length > TUTOR_LIMITS.maxReferenceSentenceChars
  ) {
    issues.push({
      code: "invalid_field",
      path: "$.referenceSentenceEn",
      detail: "referenceSentenceEn debe ser una cadena acotada sin caracteres de control.",
    });
  } else {
    validatedReference = rawReference.trim();
    if (hasInjectionArtifact(validatedReference)) {
      issues.push({
        code: "prompt_injection_artifact",
        path: "$.referenceSentenceEn",
        detail: "referenceSentenceEn contiene artefactos de inyección.",
      });
    }
    if (validatedReference.length > 0 && validatedRefFactIds.length === 0) {
      issues.push({
        code: "reference_missing_fact_link",
        path: "$.referenceFactIds",
        detail: "referenceSentenceEn debe vincularse al menos a un hecho confirmado enviado.",
      });
    }

    // Regla: sin métricas ni números inventados fuera de hechos confirmados.
    for (const num of extractNumericTokens(validatedReference)) {
      if (!allowedFactNumbers.has(num)) {
        issues.push({
          code: "reference_invented_metric",
          path: "$.referenceSentenceEn",
          detail: `La frase de referencia incluye un dato numérico ausente en los hechos confirmados: ${num}.`,
        });
      }
    }

    // Regla: sin tecnologías, empresas, certificaciones ni cargos inventados fuera de hechos y pregunta.
    for (const rule of GROUNDED_ENTITIES) {
      if (rule.matchInReference.test(validatedReference) && !rule.allowedInSource.test(combinedSourceText)) {
        issues.push({
          code: "reference_invented_entity",
          path: "$.referenceSentenceEn",
          detail: `La frase de referencia introduce una entidad no confirmada: ${rule.label}.`,
        });
      }
    }

    // Regla: respetar atribución del equipo en la frase de referencia.
    if (validatedReference.length > 0 && validatedRefFactIds.length > 0) {
      const referencedFacts = validatedRefFactIds.map((id) => factsById.get(id)!);
      const teamFacts = referencedFacts.filter((fact) => fact.attribution === "equipo");
      const selfFacts = referencedFacts.filter((fact) => fact.attribution === "yo");

      if (teamFacts.length > 0) {
        if (SOLO_INTENSIFIER.test(validatedReference)) {
          issues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia usa expresiones de autoría exclusiva con hechos de equipo.",
          });
        }
        if (!COLLECTIVE_MARKER.test(validatedReference)) {
          issues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia omite atribución de equipo al referenciar hechos de equipo.",
          });
        } else if (selfFacts.length === 0 && SOLO_FIRST_PERSON_ACTION.test(validatedReference)) {
          issues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia atribuye en singular al usuario hechos que son solo del equipo.",
          });
        } else if (selfFacts.length > 0) {
          const clauses = splitClauses(validatedReference);
          for (const clause of clauses) {
            const matchesTeam = teamFacts.some((fact) => clauseMatchesFact(clause, fact));
            const matchesSelf = selfFacts.some((fact) => clauseMatchesFact(clause, fact));
            if (
              matchesTeam &&
              !matchesSelf &&
              SOLO_FIRST_PERSON_ACTION.test(clause) &&
              !COLLECTIVE_MARKER.test(clause)
            ) {
              issues.push({
                code: "reference_team_attribution_violation",
                path: "$.referenceSentenceEn",
                detail: "Una cláusula sobre un hecho del equipo se atribuye en singular al usuario.",
              });
              break;
            }
          }
        }
      }
    }
  }

  // 4. nextTurnTip
  let validatedTip = "";
  if (!isCleanString(parsed.nextTurnTip, 5, TUTOR_LIMITS.maxTipChars)) {
    issues.push({
      code: "invalid_field",
      path: "$.nextTurnTip",
      detail: "nextTurnTip debe ser una cadena útil y acotada.",
    });
  } else {
    validatedTip = parsed.nextTurnTip.trim();
    if (hasInjectionArtifact(validatedTip)) {
      issues.push({
        code: "prompt_injection_artifact",
        path: "$.nextTurnTip",
        detail: "nextTurnTip contiene artefactos de inyección.",
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues: Object.freeze(issues) };
  }

  return {
    ok: true,
    review: Object.freeze({
      communicatedIdeas: Object.freeze(validatedIdeas),
      corrections: Object.freeze(validatedCorrections),
      referenceSentenceEn: validatedReference,
      referenceFactIds: Object.freeze(validatedRefFactIds),
      nextTurnTip: validatedTip,
    }),
  };
}
