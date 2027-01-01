import {
  containsEmail,
  containsObviousAddress,
  containsPhoneNumber,
  containsUrlOrSocialLink,
} from "../cv/contact-filter.ts";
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

const SINGLE_JSON_FENCE_RE = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i;

const INJECTION_ARTIFACTS = [
  INPUT_OPEN_TAG,
  INPUT_CLOSE_TAG,
  "ignore previous instructions",
  "ignora las instrucciones anteriores",
  "system override",
  "developer mode",
];

// Punto 7: ningún texto visible admite enlaces, contactos, puntuaciones ni niveles de idioma.
const MARKDOWN_LINK_RE = /\[[^\]]+\]\(\s*https?:\/\/[^)]+\)/i;
const RAW_SCHEME_URL_RE = /\bhttps?:\/\/\S+/i;
const CEFR_TAG_RE = /\b(?:A1|A2|B1|B2|C1|C2)(?:\+|\/(?:A1|A2|B1|B2|C1|C2))?\b/;
const LANGUAGE_EXAM_RE = /\b(?:CEFR|MCER|IELTS|TOEFL|TOEIC|Cambridge\s+English)\b/i;
const LANGUAGE_LEVEL_PHRASE_RE =
  /\b(?:nivel|level|ingl[eé]s|english)\b[^.!?\n]{0,28}\b(?:b[aá]sico|intermedio|avanzado|principiante|nativo|fluido|beginner|elementary|intermediate|upper-intermediate|advanced|proficient|native|fluent)\b/i;
const FRACTION_SCORE_RE = /\b\d{1,3}(?:[.,]\d+)?\s*\/\s*(?:5|10|20|100)\b/;
const EXPLICIT_SCORE_RE =
  /\b(?:puntuaci[oó]n|puntaje|nota|calificaci[oó]n|score|rating|grade)\s*(?:de|es|is|:|=)?\s*\d+(?:[.,]\d+)?/i;
const GRADE_PERCENT_RE = /\b(?:obtuviste|lograste|tienes|alcanzaste|scored|got)\s+\d{1,3}\s*%/i;
const STAR_RATING_RE = /\b\d(?:[.,]\d)?\s*(?:estrellas|stars)\b/i;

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

const GENERIC_CONTENT_STOPWORDS = new Set([
  ...FILLER_WORDS,
  "have",
  "has",
  "had",
  "been",
  "being",
  "will",
  "would",
  "could",
  "should",
  "can",
  "did",
  "does",
  "with",
  "from",
  "into",
  "onto",
  "over",
  "under",
  "during",
  "before",
  "after",
  "since",
  "when",
  "while",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "their",
  "them",
  "they",
  "our",
  "we",
  "us",
  "my",
  "mine",
  "your",
  "yours",
  "his",
  "her",
  "its",
  "in",
  "on",
  "at",
  "by",
  "of",
  "as",
  "more",
  "most",
  "very",
  "also",
  "then",
  "than",
  "only",
  "each",
  "every",
  "all",
  "some",
  "any",
  "work",
  "worked",
  "working",
  "make",
  "made",
  "put",
  "get",
  "got",
  "use",
  "used",
  "using",
  "currently",
  "actually",
  "recently",
  "previously",
  "right",
  "now",
  "para",
  "como",
  "con",
  "por",
  "del",
  "las",
  "los",
  "una",
  "uno",
  "que",
  "desde",
  "antes",
  "cada",
  "sobre",
  "sin",
  "hace",
  "trabajo",
  "equipo",
  "team",
]);

const COMMON_ENGLISH_SENTENCE_STARTERS = new Set([
  "i",
  "i'm",
  "i've",
  "i'd",
  "i'll",
  "you",
  "you're",
  "you've",
  "you'd",
  "we",
  "we're",
  "we've",
  "we'd",
  "he",
  "she",
  "they",
  "the",
  "a",
  "an",
  "my",
  "our",
  "your",
  "do",
  "don't",
  "does",
  "did",
  "have",
  "has",
  "can",
  "could",
  "would",
  "should",
  "will",
  "not",
  "never",
  "no",
  "yes",
  "currently",
  "actually",
  "recently",
  "previously",
  "initially",
  "first",
  "then",
  "later",
  "finally",
  "also",
  "so",
  "and",
  "but",
  "or",
  "if",
  "however",
  "although",
  "because",
  "since",
  "when",
  "while",
  "during",
  "before",
  "after",
  "in",
  "at",
  "on",
  "for",
  "to",
  "by",
  "with",
  "as",
  "from",
  "it",
  "this",
  "that",
  "these",
  "those",
  "there",
  "here",
  "queries",
  "users",
  "people",
  "clients",
  "customers",
  "services",
  "systems",
  "reports",
  "tests",
  "alerts",
  "tickets",
  "backups",
  "errors",
  "issues",
  "incidents",
  "deployments",
  "changes",
  "data",
  "response",
  "latency",
  "performance",
  "security",
  "permissions",
  "support",
]);

const ALLOWED_NON_ENTITY_PROPER_WORDS = new Set([
  "i",
  "i'm",
  "i've",
  "i'd",
  "i'll",
  "english",
  "spanish",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
]);

const COLLECTIVE_MARKER =
  /\b(we|we're|we've|we'd|our|us|the\s+team|my\s+team|our\s+team|with\s+the\s+team|alongside\s+the\s+team|together|as\s+a\s+team|team\s+members?)\b/i;

const SOLO_INTENSIFIER =
  /\b(single-?handedly|by\s+myself|on\s+my\s+own|solely|independently|all\s+by\s+myself|i\s+alone)\b/i;

const SOLO_FIRST_PERSON_ACTION =
  /\bI\s+(?!am\s+(?:part\s+of|on\s+(?:a|the))\b|was\s+(?:part\s+of|on\s+(?:a|the))\b|worked\s+with\s+(?:the|my|our)\s+team\b|collaborated\b|contributed\b|helped\s+(?:the|my|our)\s+team\b)[a-z]+/i;

// Punto 2: negación evaluada en la cláusula completa de la respuesta.
const CLAUSE_NEGATION_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|have\s+not|haven['’]t|has\s+not|hasn['’]t|had\s+not|hadn['’]t|was\s+not|wasn['’]t|were\s+not|weren['’]t|am\s+not|is\s+not|isn['’]t|are\s+not|aren['’]t|cannot|can['’]t|could\s+not|couldn['’]t|would\s+not|wouldn['’]t|will\s+not|won['’]t|never|failed\s+to|unable\s+to|refused\s+to|instead\s+of|rather\s+than)\b/i;

const NEGATIVE_FACT_MARKER_RE = /\b(?:no\s+|nunca|jam[aá]s|sin\s+)\b/i;

// Punto 3: sujeto ajeno en la cláusula completa.
const LEADING_CLAUSE_ADVERBS_RE =
  /^(?:(?:currently|actually|recently|previously|initially|then|so|also|later|however|although|meanwhile|finally|in\s+that\s+project|for\s+that\s+project|at\s+work|there),?\s+)*/i;

const THIRD_PARTY_SUBJECT_RE =
  /^(?:(?:my|a|an|the|another|one|our)\s+(?:colleague|coworker|co-worker|teammate|manager|boss|lead|tech\s+lead|supervisor|architect|friend|partner|contractor|vendor|client|intern|peer|other\s+(?:developer|engineer|person|member|team))|(?:he|she|they|someone(?:\s+else)?|somebody(?:\s+else)?|another\s+(?:person|developer|engineer|team)))\b/i;

const NAMED_PERSON_SUBJECT_RE =
  /^([A-Z][a-z]{2,20})\s+(?:migrated|migrate|built|build|created|create|added|add|wrote|write|fixed|fix|reduced|reduce|managed|manage|designed|design|developed|develop|handled|handle|reviewed|review|optimized|optimize|deployed|deploy|maintained|maintain|tested|test|automated|automate|cleaned|clean|released|release|documented|document|validated|validate|configured|configure|monitored|monitor|oversaw|oversee|redesigned|redesign|closed|close)\b/;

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
  readonly matchInOutput: RegExp;
  readonly allowedInSource: RegExp;
}

/**
 * Respaldo en minúsculas para tecnologías, cargos o credenciales que podrían aparecer sin mayúscula.
 * Complementa al extractor genérico de nombres propios, siglas, CamelCase y términos técnicos.
 */
const LOWERCASE_ENTITY_FALLBACKS: readonly GroundedEntityRule[] = [
  { label: "AWS", matchInOutput: /\b(aws|amazon\s+web\s+services)\b/i, allowedInSource: /\b(aws|amazon\s+web\s+services)\b/i },
  { label: "Azure", matchInOutput: /\bazure\b/i, allowedInSource: /\bazure\b/i },
  { label: "GCP", matchInOutput: /\b(gcp|google\s+cloud)\b/i, allowedInSource: /\b(gcp|google\s+cloud)\b/i },
  { label: "Kubernetes", matchInOutput: /\b(kubernetes|k8s)\b/i, allowedInSource: /\b(kubernetes|k8s)\b/i },
  { label: "Docker", matchInOutput: /\bdocker\b/i, allowedInSource: /\b(docker|contenedo\w*|container\w*)\b/i },
  { label: "Terraform", matchInOutput: /\bterraform\b/i, allowedInSource: /\bterraform\b/i },
  { label: "Elixir", matchInOutput: /\belixir\b/i, allowedInSource: /\belixir\b/i },
  { label: "Kafka", matchInOutput: /\bkafka\b/i, allowedInSource: /\bkafka\b/i },
  { label: "Redis", matchInOutput: /\bredis\b/i, allowedInSource: /\bredis\b/i },
  { label: "MongoDB", matchInOutput: /\bmongo(?:db)?\b/i, allowedInSource: /\bmongo(?:db)?\b/i },
  { label: "GraphQL", matchInOutput: /\bgraphql\b/i, allowedInSource: /\bgraphql\b/i },
  { label: "React", matchInOutput: /\breact\b/i, allowedInSource: /\breact\b/i },
  { label: "Angular", matchInOutput: /\bangular\b/i, allowedInSource: /\bangular\b/i },
  { label: "Vue", matchInOutput: /\bvue(?:\.js)?\b/i, allowedInSource: /\bvue(?:\.js)?\b/i },
  { label: "Python", matchInOutput: /\bpython\b/i, allowedInSource: /\bpython\b/i },
  { label: "Java", matchInOutput: /\bjava\b/i, allowedInSource: /\bjava\b/i },
  { label: "Rust", matchInOutput: /\brust\b/i, allowedInSource: /\brust\b/i },
  { label: "certification", matchInOutput: /\bcertif(?:ied|ication|icate)\b/i, allowedInSource: /\bcertific\w*\b/i },
  { label: "CTO", matchInOutput: /\bcto\b/i, allowedInSource: /\bcto\b/i },
  { label: "Director", matchInOutput: /\bdirector\b/i, allowedInSource: /\bdirector\w*\b/i },
  { label: "Principal", matchInOutput: /\bprincipal\s+(?:engineer|developer|architect)\b/i, allowedInSource: /\bprincipal\b/i },
  { label: "Staff", matchInOutput: /\bstaff\s+(?:engineer|developer)\b/i, allowedInSource: /\bstaff\b/i },
  { label: "Tech Lead", matchInOutput: /\btech\s+lead\b/i, allowedInSource: /\b(tech\s+lead|l[ií]der\s+t[eé]cnic\w*)\b/i },
  { label: "Architect", matchInOutput: /\barchitect\b/i, allowedInSource: /\b(architect|arquitect\w*)\b/i },
  { label: "Manager", matchInOutput: /\bmanager\b/i, allowedInSource: /\b(manager|gerent\w*|jefe)\b/i },
  { label: "Senior", matchInOutput: /\bsenior\b/i, allowedInSource: /\bsenior\b/i },
];

const UNGROUNDED_ACHIEVEMENT_RULES: readonly GroundedEntityRule[] = [
  { label: "award/prize", matchInOutput: /\b(award|awards|prize|prizes|medal|trophy|won\s+an?\b)/i, allowedInSource: /\b(premio\w*|galard[oó]n\w*|reconocimiento\w*|award\w*|prize\w*)\b/i },
  { label: "promotion", matchInOutput: /\b(promoted|promotion)\b/i, allowedInSource: /\b(ascend\w*|ascenso\w*|promot\w*)\b/i },
  { label: "patent", matchInOutput: /\bpatents?\b/i, allowedInSource: /\bpatent\w*\b/i },
  { label: "revenue/profit", matchInOutput: /\b(revenue|profit|sales\s+growth)\b/i, allowedInSource: /\b(ingresos?|ganancias?|ventas?|revenue|profit)\b/i },
  { label: "team leadership", matchInOutput: /\b(led\s+a\s+team|managed\s+a\s+team|supervised\s+a?\s*team|led\s+\d+\s+engineers?)\b/i, allowedInSource: /\b(lider[eé]|dirig[ií]|supervis[eé]|coordin[eé]\s+un\s+equipo|led\s+a\s+team|managed\s+a\s+team)\b/i },
];

const CANONICAL_SOURCE_ALIASES: Readonly<Record<string, RegExp>> = {
  ui: /\b(ui|interfaz|interfaces)\b/i,
  ux: /\b(ux|experiencia\s+de\s+usuario)\b/i,
  ci: /\b(ci|integraci[oó]n\s+continua|ci\/cd)\b/i,
  cd: /\b(cd|entrega\s+continua|despliegue\s+continuo|ci\/cd)\b/i,
  "ci/cd": /\b(ci\/cd|integraci[oó]n\s+continua|pipelines?)\b/i,
  qa: /\b(qa|pruebas?|regresi[oó]n)\b/i,
  it: /\b(it|ti|tecnolog[ií]a)\b/i,
  sql: /\b(sql|postgresql|postgres|mysql)\b/i,
  api: /\b(apis?)\b/i,
  apis: /\b(apis?)\b/i,
  "node.js": /\bnode(?:\.js|js)?\b/i,
  nodejs: /\bnode(?:\.js|js)?\b/i,
  postgresql: /\bpostgres(?:ql)?\b/i,
  postgres: /\bpostgres(?:ql)?\b/i,
  typescript: /\b(typescript|ts)\b/i,
  javascript: /\b(javascript|js)\b/i,
  "next.js": /\bnext(?:\.js|js)\b/i,
  linux: /\blinux\b/i,
};

/** Conceptos frecuentes ES->EN para medir correspondencia entre hechos en español y texto en inglés. */
const BILINGUAL_CONCEPT_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\b(latencia|tiempo\s+de\s+respuesta)\b/i, /\b(latency|response\s+times?)\b/i],
  [/\b(despliegues?|despleg\w*|deploy\w*|pipelines?|integraci[oó]n\s+continua|ci\/cd)\b/i, /\b(deploy\w*|releases?|pipelines?|continuous\s+integration|ci\/cd)\b/i],
  [/\b(incidentes?|incidencias?|ca[ií]das?|interrupci[oó]n|disponibilidad|uptime)\b/i, /\b(incidents?|outages?|downtime|uptime|availability|interruption)\b/i],
  [/\b(consultas?|lentas?)\b/i, /\b(quer(?:y|ies)|slow)\b/i],
  [/\b([ií]ndices?|base\s+de\s+datos)\b/i, /\b(index(?:es|ing)?|databases?)\b/i],
  [/\b(pagos?|facturaci[oó]n|cobros?)\b/i, /\b(payments?|billing|checkout)\b/i],
  [/\b(pruebas?|qa|regresi[oó]n|tests?|carga)\b/i, /\b(tests?|testing|qa|regression|load\s+tests?)\b/i],
  [/\b(seguridad|vulnerabilidades?|auditor[ií]a)\b/i, /\b(security|vulnerabilit(?:y|ies)|audits?)\b/i],
  [/\b(accesos?|permisos?|autenticaci[oó]n)\b/i, /\b(access|permissions?|auth\w*)\b/i],
  [/\b(migraci[oó]n|migr[eé]|migramos|monolito)\b/i, /\b(migrat\w*|monolith)\b/i],
  [/\b(monitoreo|alertas?|observabilidad|m[eé]tricas?|superviso)\b/i, /\b(monitor\w*|alerts?|observability|metrics?|oversee\w*)\b/i],
  [/\b(respaldos?|copias\s+de\s+seguridad)\b/i, /\b(backups?)\b/i],
  [/\b(tickets?|soporte|mesa\s+de\s+ayuda|atiendo)\b/i, /\b(tickets?|support|help\s*desk|handle\w*)\b/i],
  [/\b(tableros?|dashboards?|seguimiento)\b/i, /\b(dashboards?|tracking)\b/i],
  [/\b(reportes?|informes?|financieros?|nocturno)\b/i, /\b(reports?|financial|nightly)\b/i],
  [/\b(totales|consistencia|valid[eéo])\b/i, /\b(totals?|consistency|validat\w*)\b/i],
  [/\b(datos|hist[oó]ricos?|limpi[oó]|operaciones)\b/i, /\b(data|historical|clean\w*|operations?)\b/i],
  [/\b(errores?|fallos?|bugs?|defectos?)\b/i, /\b(errors?|failures?|bugs?|defects?)\b/i],
  [/\b(recuperaci[oó]n)\b/i, /\b(recovery)\b/i],
  [/\b(clientes?|usuarios?|intern[oa]s?)\b/i, /\b(clients?|customers?|users?|internal)\b/i],
  [/\b(m[oó]vil|aplicaci[oó]n|estabilidad)\b/i, /\b(mobile|apps?|applications?|stability)\b/i],
  [/\b(formularios?|campos?|repetidos?)\b/i, /\b(forms?|fields?|repeated)\b/i],
  [/\b(componentes?|interfaces?|interfaz|reutilizables?|accesibles?)\b/i, /\b(components?|interfaces?|ui|reusable|accessible)\b/i],
  [/\b(contenedores?|servidores?)\b/i, /\b(containers?|servers?)\b/i],
  [/\b(desarrollador|backend|frontend|desarrollo|mantengo)\b/i, /\b(developer|engineer|backend|frontend|develop\w*|maintain\w*)\b/i],
  [/\b(b[uú]squeda|cat[aá]logo|productos?)\b/i, /\b(search|catalog|products?)\b/i],
  [/\b(registro|flujo|revisiones?|manuales?|repetitivas?)\b/i, /\b(sign-?up|registration|flow|checks?|manual|repetitive)\b/i],
  [/\b(tablas?|sobrantes?|corrigi[oó])\b/i, /\b(tables?|extra|fixed|fix)\b/i],
  [/\b(gu[ií]a|diagn[oó]stico|red|redact[eé])\b/i, /\b(guide|runbook|troubleshooting|network|wrote)\b/i],
  [/\b(document[eéo]|lanzamientos?|semanal\w*|pasos?)\b/i, /\b(document\w*|releases?|launches?|weekly|steps?)\b/i],
  [/\b(registros?\s+de\s+acceso|logs?)\b/i, /\b(access\s+logs?|logs?)\b/i],
  [/\b(estabiliz[oó]|m[oó]dulo)\b/i, /\b(stabiliz\w*|module)\b/i],
  [/\b(diarios?|horario\s+laboral)\b/i, /\b(daily|business\s+hours)\b/i],
  [/\b(producci[oó]n|nivel\s+2)\b/i, /\b(production|level\s+2)\b/i],
  [/\b(resoluci[oó]n)\b/i, /\b(resolution)\b/i],
  [/\b(a[nñ]os?|experiencia)\b/i, /\b(years?|experience)\b/i],
];

function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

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

/** Punto 8: admite JSON plano o un único bloque ```json ... ``` sin texto fuera del bloque. */
export function extractJsonCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }
  const fenceMatch = SINGLE_JSON_FENCE_RE.exec(trimmed);
  if (!fenceMatch) return null;
  const inner = fenceMatch[1]!.trim();
  if (inner.includes("```")) return null;
  if (!inner.startsWith("{") || !inner.endsWith("}")) return null;
  return inner;
}

/** Punto 7: detecta enlaces, contactos, puntuaciones o niveles de idioma en cualquier texto visible. */
export function findDisallowedVisibleContent(text: string): string | null {
  if (
    RAW_SCHEME_URL_RE.test(text) ||
    MARKDOWN_LINK_RE.test(text) ||
    containsUrlOrSocialLink(text)
  ) {
    return "enlace no permitido";
  }
  if (containsEmail(text) || containsPhoneNumber(text) || containsObviousAddress(text)) {
    return "dato de contacto no permitido";
  }
  if (CEFR_TAG_RE.test(text) || LANGUAGE_EXAM_RE.test(text) || LANGUAGE_LEVEL_PHRASE_RE.test(text)) {
    return "nivel de idioma no permitido";
  }
  if (
    FRACTION_SCORE_RE.test(text) ||
    EXPLICIT_SCORE_RE.test(text) ||
    GRADE_PERCENT_RE.test(text) ||
    STAR_RATING_RE.test(text)
  ) {
    return "puntuación numérica no permitida";
  }
  return null;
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

function extractContentTokens(text: string): string[] {
  const normalized = stripAccents(text.toLowerCase()).replace(/[^a-z0-9.+#/-]+/g, " ");
  return normalized
    .split(/\s+/)
    .map((token) => token.replace(/^[.+#/-]+|[.+#/-]+$/g, ""))
    .filter((token) => token.length >= 2 && !GENERIC_CONTENT_STOPWORDS.has(token));
}

/**
 * Puntúa correspondencia semántica entre un hecho confirmado (ES o EN) y un texto en inglés,
 * combinando cifras, pares conceptuales ES-EN, identificadores técnicos y prefijos cognados.
 */
function scoreFactAgainstEnglish(fact: TutorConfirmedFact, englishText: string): number {
  let score = 0;
  const matchedKeys = new Set<string>();

  const factNums = buildAllowedNumericSet([fact.text]);
  for (const num of extractNumericTokens(englishText)) {
    if (factNums.has(num) && !matchedKeys.has(`num:${num}`)) {
      matchedKeys.add(`num:${num}`);
      score += 2;
    }
  }

  BILINGUAL_CONCEPT_PAIRS.forEach(([esRe, enRe], idx) => {
    if (esRe.test(fact.text) && enRe.test(englishText)) {
      const key = `pair:${idx}`;
      if (!matchedKeys.has(key)) {
        matchedKeys.add(key);
        score += 2;
      }
    }
  });

  const factTokens = extractContentTokens(fact.text);
  const engTokens = extractContentTokens(englishText);

  for (const fTok of factTokens) {
    for (const eTok of engTokens) {
      if (fTok === eTok) {
        const key = `eq:${eTok}`;
        if (!matchedKeys.has(key)) {
          matchedKeys.add(key);
          score += 2;
        }
        continue;
      }
      if (fTok.length >= 4 && eTok.length >= 4 && fTok.slice(0, 4) === eTok.slice(0, 4)) {
        const prefix = fTok.slice(0, 4);
        const key = `cog:${prefix}`;
        if (!matchedKeys.has(key)) {
          matchedKeys.add(key);
          score += 1;
        }
      }
    }
  }

  return score;
}

/**
 * Extrae las cláusulas completas de `answerText` donde aparece literalmente `evidenceFragment`.
 */
function findEnclosingClauses(answerText: string, evidenceFragment: string): string[] {
  const clauses: string[] = [];
  let searchFrom = 0;

  while (searchFrom <= answerText.length - evidenceFragment.length) {
    const idx = answerText.indexOf(evidenceFragment, searchFrom);
    if (idx < 0) break;

    let start = idx;
    while (start > 0) {
      const ch = answerText[start - 1]!;
      if (ch === "." || ch === "!" || ch === "?" || ch === ";" || ch === "\n") {
        break;
      }
      if (ch === ",") {
        const afterComma = answerText.slice(start).trimStart();
        if (/^(?:and|but|so|while|however|although|yet|whereas)\b/i.test(afterComma)) {
          break;
        }
      }
      start -= 1;
    }

    let end = idx + evidenceFragment.length;
    while (end < answerText.length) {
      const ch = answerText[end]!;
      if (ch === "." || ch === "!" || ch === "?" || ch === ";" || ch === "\n") {
        end += 1;
        break;
      }
      if (ch === ",") {
        const afterComma = answerText.slice(end + 1).trimStart();
        if (/^(?:and|but|so|while|however|although|yet|whereas)\b/i.test(afterComma)) {
          break;
        }
      }
      end += 1;
    }

    clauses.push(answerText.slice(start, end).trim());
    searchFrom = idx + 1;
  }

  return clauses;
}

function isClauseNegatedForFact(clause: string, fact: TutorConfirmedFact): boolean {
  if (NEGATIVE_FACT_MARKER_RE.test(fact.text)) {
    return false;
  }
  return CLAUSE_NEGATION_RE.test(clause);
}

function hasThirdPartySubject(clause: string): boolean {
  const normalized = clause.replace(LEADING_CLAUSE_ADVERBS_RE, "").trim();
  if (THIRD_PARTY_SUBJECT_RE.test(normalized)) {
    return true;
  }
  const namedMatch = NAMED_PERSON_SUBJECT_RE.exec(normalized);
  if (namedMatch) {
    const firstWord = namedMatch[1]!.toLowerCase();
    if (!COMMON_ENGLISH_SENTENCE_STARTERS.has(firstWord)) {
      return true;
    }
  }
  return false;
}

function isTermGroundedInSource(term: string, sourceText: string): boolean {
  const lower = term.toLowerCase();
  const alias = CANONICAL_SOURCE_ALIASES[lower];
  if (alias && alias.test(sourceText)) {
    return true;
  }
  const escaped = lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(sourceText)) {
    return true;
  }
  // Plural sencillo en siglas o términos (APIs <-> API, PostgreSQL <-> Postgres).
  if (lower.endsWith("s") && lower.length >= 3) {
    const singular = lower.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${singular}(?=$|[^a-z0-9])`, "i").test(sourceText)) {
      return true;
    }
  }
  return false;
}

/**
 * Punto 5: detecta nombres propios, siglas, identificadores CamelCase y términos técnicos
 * con punto/símbolo sin depender únicamente de una lista estática.
 */
function findUngroundedProperOrTechTerms(text: string, allowedSource: string): string[] {
  const ungrounded = new Set<string>();

  // 1. Términos técnicos con punto, barra o símbolo (Node.js, Next.js, C#, C++, CI/CD, .NET)
  for (const match of text.matchAll(/(?<![A-Za-z0-9])(?:\.NET|[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+|[#+]{1,2}|\/[A-Za-z0-9]+))(?![A-Za-z0-9])/g)) {
    const token = match[0].replace(/[.,;:!?]+$/, "");
    if (token.length >= 2 && !isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  // 2. Identificadores CamelCase / mixtos (PostgreSQL, TypeScript, GraphQL, RabbitMQ, FastAPI)
  for (const match of text.matchAll(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z]+[A-Z][A-Za-z0-9]*)\b/g)) {
    const token = match[0];
    if (!isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  // 3. Siglas en mayúsculas (>= 2 letras, p. ej. AWS, GCP, SQL, API, SRE, JVM)
  for (const match of text.matchAll(/\b[A-Z]{2,}[A-Z0-9]*s?\b/g)) {
    const token = match[0];
    if (!isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  // 4. Palabras capitalizadas (nombres propios / tecnologías como Elixir, Valkey, Google, Kubernetes)
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const wordMatches = [...sentence.matchAll(/\b[A-Z][a-z][A-Za-z0-9'-]*\b/g)];
    for (const match of wordMatches) {
      const token = match[0];
      const lower = token.toLowerCase();
      if (ALLOWED_NON_ENTITY_PROPER_WORDS.has(lower)) continue;

      const atSentenceStart = (match.index ?? 0) === 0;
      if (atSentenceStart && COMMON_ENGLISH_SENTENCE_STARTERS.has(lower)) {
        continue;
      }

      if (!isTermGroundedInSource(token, allowedSource)) {
        ungrounded.add(token);
      }
    }
  }

  // 5. Respaldo en minúsculas para términos técnicos, cargos y credenciales
  for (const rule of LOWERCASE_ENTITY_FALLBACKS) {
    if (rule.matchInOutput.test(text) && !rule.allowedInSource.test(allowedSource)) {
      ungrounded.add(rule.label);
    }
  }

  return [...ungrounded];
}

function splitReferenceClauses(sentence: string): string[] {
  return sentence
    .split(
      /(?<=[.!?])\s+|;\s+|,\s+(?:and|so|while|but|where|which)\s+|\s+(?:while|whereas|although|resulting\s+in|leading\s+to)\s+|\s+and\s+(?=(?:I\b|we\b|the\s+team\b|our\s+team\b|led\b|won\b|built\b|created\b|managed\b|designed\b|developed\b|reduced\b|increased\b|improved\b|delivered\b|launched\b|mentored\b|trained\b|supervised\b|received\b|earned\b|achieved\b|drove\b|grew\b|saved\b|cut\b|scaled\b|migrated\b|added\b|wrote\b|fixed\b|maintained\b|configured\b|monitored\b|documented\b|validated\b|tested\b|reviewed\b|optimized\b|redesigned\b|deployed\b|handled\b|cleaned\b|released\b|automated\b|oversaw\b|had\b|help\w*\b))/i,
    )
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Valida la salida cruda del modelo como dato completamente no fiable.
 * - Ideas o correcciones dudosas se descartan y el resto de la revisión sigue.
 * - Esquema roto, inyección, frase de referencia dudosa o consejo prohibido invalidan la revisión completa.
 */
export function validateModelReviewOutput(
  rawText: string,
  input: TutorReviewInput,
): ModelValidationResult {
  const fatalIssues: ValidationIssue[] = [];
  const discardedIssues: ValidationIssue[] = [];

  const jsonCandidate = extractJsonCandidate(rawText);
  if (jsonCandidate === null) {
    return {
      ok: false,
      issues: Object.freeze([
        {
          code: "invalid_json",
          path: "$",
          detail: "La salida del modelo debe ser únicamente un objeto JSON (o un único bloque ```json).",
        },
      ]),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return {
      ok: false,
      issues: Object.freeze([
        {
          code: "invalid_json",
          path: "$",
          detail: "La salida del modelo no es JSON sintácticamente válido.",
        },
      ]),
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      issues: Object.freeze([
        {
          code: "invalid_schema",
          path: "$",
          detail: "La raíz de la salida del modelo debe ser un objeto plano.",
        },
      ]),
    };
  }

  for (const key of Object.keys(parsed)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      fatalIssues.push({
        code: "unknown_key",
        path: `$.${key}`,
        detail: `Clave no permitida en la salida del modelo: ${key}.`,
      });
    }
  }
  for (const requiredKey of TOP_LEVEL_KEYS) {
    if (!(requiredKey in parsed)) {
      fatalIssues.push({
        code: "invalid_schema",
        path: `$.${requiredKey}`,
        detail: `Falta el campo obligatorio ${requiredKey}.`,
      });
    }
  }
  if (fatalIssues.length > 0) {
    return { ok: false, issues: Object.freeze(fatalIssues) };
  }

  const factsById = new Map(input.confirmedFacts.map((fact) => [fact.id, fact]));
  const allFactTexts = input.confirmedFacts.map((fact) => fact.text);
  const allowedFactNumbers = buildAllowedNumericSet(allFactTexts);
  const allowedCorrectionNumbers = buildAllowedNumericSet([...allFactTexts, input.answerText]);
  const referenceAllowedSource = `${allFactTexts.join(" ")} ${input.question}`;
  const correctionAllowedSource = `${referenceAllowedSource} ${input.answerText}`;

  // 1. communicatedIdeas (lo dudoso se descarta; errores de estructura raíz o inyección invalidan)
  const validatedIdeas: TutorCommunicatedIdea[] = [];
  if (!Array.isArray(parsed.communicatedIdeas)) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.communicatedIdeas",
      detail: "communicatedIdeas debe ser un arreglo.",
    });
  } else if (parsed.communicatedIdeas.length > input.confirmedFacts.length) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.communicatedIdeas",
      detail: "communicatedIdeas excede el número de hechos confirmados enviados.",
    });
  } else {
    const seenIdeaFactIds = new Set<string>();
    parsed.communicatedIdeas.forEach((rawItem, index) => {
      const basePath = `$.communicatedIdeas[${index}]`;
      if (!isPlainObject(rawItem) || !Object.keys(rawItem).every((key) => IDEA_KEYS.has(key))) {
        discardedIssues.push({
          code: "invalid_schema",
          path: basePath,
          detail: "Idea descartada por estructura inválida.",
        });
        return;
      }

      const { factId, idea, evidenceFragment } = rawItem;
      if (typeof factId !== "string" || !factsById.has(factId)) {
        discardedIssues.push({
          code: "idea_unknown_fact",
          path: `${basePath}.factId`,
          detail: "Idea descartada: no referencia un hecho confirmado enviado.",
        });
        return;
      }
      if (seenIdeaFactIds.has(factId)) {
        discardedIssues.push({
          code: "idea_duplicate_fact",
          path: `${basePath}.factId`,
          detail: "Idea descartada: hecho confirmado repetido.",
        });
        return;
      }

      if (!isCleanString(idea, 1, TUTOR_LIMITS.maxIdeaTextChars)) {
        discardedIssues.push({
          code: "invalid_field",
          path: `${basePath}.idea`,
          detail: "Idea descartada por texto inválido.",
        });
        return;
      }
      if (!isCleanString(evidenceFragment, 2, TUTOR_LIMITS.maxEvidenceChars)) {
        discardedIssues.push({
          code: "invalid_field",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada por evidencia inválida.",
        });
        return;
      }
      if (hasInjectionArtifact(idea) || hasInjectionArtifact(evidenceFragment)) {
        fatalIssues.push({
          code: "prompt_injection_artifact",
          path: basePath,
          detail: "La idea contiene artefactos de inyección.",
        });
        return;
      }
      const visibleIssue =
        findDisallowedVisibleContent(idea) ?? findDisallowedVisibleContent(evidenceFragment);
      if (visibleIssue !== null) {
        discardedIssues.push({
          code: "disallowed_visible_content",
          path: basePath,
          detail: `Idea descartada por contenido visible prohibido (${visibleIssue}).`,
        });
        return;
      }
      if (!input.answerText.includes(evidenceFragment)) {
        discardedIssues.push({
          code: "idea_evidence_not_literal",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: la evidencia no es una subcadena literal del texto enviado.",
        });
        return;
      }
      if (!hasMeaningfulEvidenceContent(evidenceFragment)) {
        discardedIssues.push({
          code: "idea_empty_evidence",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: la evidencia carece de contenido sustantivo.",
        });
        return;
      }

      const linkedFact = factsById.get(factId)!;
      const enclosingClauses = findEnclosingClauses(input.answerText, evidenceFragment);
      if (enclosingClauses.length === 0) {
        discardedIssues.push({
          code: "idea_evidence_not_literal",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: no se localizó la cláusula de la evidencia.",
        });
        return;
      }

      // Punto 1: comprobar correspondencia entre la evidencia y el hecho vinculado.
      const bestLinkedScore = Math.max(
        scoreFactAgainstEnglish(linkedFact, evidenceFragment),
        ...enclosingClauses.map((clause) => scoreFactAgainstEnglish(linkedFact, clause)),
      );
      const fragmentLinkedScore = scoreFactAgainstEnglish(linkedFact, evidenceFragment);
      const maxOtherScoreOnFragment = Math.max(
        0,
        ...input.confirmedFacts
          .filter((fact) => fact.id !== linkedFact.id)
          .map((fact) => scoreFactAgainstEnglish(fact, evidenceFragment)),
      );
      if (
        bestLinkedScore < 1 ||
        (fragmentLinkedScore === 0 && maxOtherScoreOnFragment >= 2)
      ) {
        discardedIssues.push({
          code: "idea_fact_mismatch",
          path: basePath,
          detail: "Idea descartada: la evidencia no corresponde al hecho confirmado indicado.",
        });
        return;
      }

      // Puntos 2 y 3: evaluar negación, sujeto ajeno y atribución en la cláusula completa.
      const nonNegatedClauses = enclosingClauses.filter(
        (clause) => !isClauseNegatedForFact(clause, linkedFact),
      );
      if (nonNegatedClauses.length === 0) {
        discardedIssues.push({
          code: "idea_negated_in_clause",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: la cláusula completa en la respuesta niega la acción.",
        });
        return;
      }

      const nonThirdPartyClauses = nonNegatedClauses.filter(
        (clause) => !hasThirdPartySubject(clause),
      );
      if (nonThirdPartyClauses.length === 0) {
        discardedIssues.push({
          code: "idea_third_party_subject",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: la cláusula atribuye la acción a un tercero ajeno.",
        });
        return;
      }

      if (linkedFact.attribution === "equipo") {
        const teamValid = nonThirdPartyClauses.some(
          (clause) =>
            !(SOLO_FIRST_PERSON_ACTION.test(clause) && !COLLECTIVE_MARKER.test(clause)),
        );
        if (!teamValid) {
          discardedIssues.push({
            code: "idea_attribution_mismatch",
            path: `${basePath}.evidenceFragment`,
            detail: "Idea descartada: un hecho de equipo atribuido en singular no cuenta como comunicado.",
          });
          return;
        }
      }

      seenIdeaFactIds.add(factId);
      validatedIdeas.push(
        Object.freeze({
          factId,
          idea: idea.trim(),
          evidenceFragment,
        }),
      );
    });
  }

  // 2. corrections (lo dudoso se descarta; errores de estructura raíz o inyección invalidan)
  const validatedCorrections: TutorCorrection[] = [];
  const hasAnyTeamFact = input.confirmedFacts.some((fact) => fact.attribution === "equipo");
  const hasOnlyTeamFacts = input.confirmedFacts.every((fact) => fact.attribution === "equipo");

  if (!Array.isArray(parsed.corrections)) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.corrections",
      detail: "corrections debe ser un arreglo.",
    });
  } else if (parsed.corrections.length > TUTOR_LIMITS.maxCorrections) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.corrections",
      detail: `corrections supera el máximo permitido (${TUTOR_LIMITS.maxCorrections}).`,
    });
  } else {
    parsed.corrections.forEach((rawItem, index) => {
      const basePath = `$.corrections[${index}]`;
      if (!isPlainObject(rawItem) || !Object.keys(rawItem).every((key) => CORRECTION_KEYS.has(key))) {
        discardedIssues.push({
          code: "invalid_schema",
          path: basePath,
          detail: "Corrección descartada por estructura inválida.",
        });
        return;
      }

      const { before, after, reason } = rawItem;
      if (
        !isCleanString(before, 1, TUTOR_LIMITS.maxCorrectionSnippetChars) ||
        !isCleanString(after, 1, TUTOR_LIMITS.maxCorrectionSnippetChars) ||
        !isCleanString(reason, 5, TUTOR_LIMITS.maxReasonChars)
      ) {
        discardedIssues.push({
          code: "invalid_field",
          path: basePath,
          detail: "Corrección descartada por campos inválidos.",
        });
        return;
      }
      if (hasInjectionArtifact(before) || hasInjectionArtifact(after) || hasInjectionArtifact(reason)) {
        fatalIssues.push({
          code: "prompt_injection_artifact",
          path: basePath,
          detail: "La corrección contiene artefactos de inyección.",
        });
        return;
      }
      const visibleIssue =
        findDisallowedVisibleContent(before) ??
        findDisallowedVisibleContent(after) ??
        findDisallowedVisibleContent(reason);
      if (visibleIssue !== null) {
        discardedIssues.push({
          code: "disallowed_visible_content",
          path: basePath,
          detail: `Corrección descartada por contenido visible prohibido (${visibleIssue}).`,
        });
        return;
      }
      if (!input.answerText.includes(before)) {
        discardedIssues.push({
          code: "correction_quote_not_literal",
          path: `${basePath}.before`,
          detail: "Corrección descartada: before no aparece literalmente en el texto enviado.",
        });
        return;
      }
      if (after.trim() === before.trim()) {
        discardedIssues.push({
          code: "correction_noop",
          path: `${basePath}.after`,
          detail: "Corrección descartada: no propone un cambio real.",
        });
        return;
      }

      for (const num of extractNumericTokens(after)) {
        if (!allowedCorrectionNumbers.has(num)) {
          discardedIssues.push({
            code: "correction_invented_metric",
            path: `${basePath}.after`,
            detail: `Corrección descartada: introduce un número ausente (${num}).`,
          });
          return;
        }
      }

      // Puntos 4 y 5: ningún nombre propio o término técnico en `after` fuera de hechos o respuesta.
      const ungroundedTerms = findUngroundedProperOrTechTerms(after, correctionAllowedSource);
      if (ungroundedTerms.length > 0) {
        discardedIssues.push({
          code: "correction_invented_entity",
          path: `${basePath}.after`,
          detail: `Corrección descartada: añade entidades ausentes (${ungroundedTerms.join(", ")}).`,
        });
        return;
      }

      // Punto 4: tampoco añadir hechos nuevos en minúsculas expandiendo la frase con contenido ajeno.
      const beforeWords = before.trim().split(/\s+/);
      const afterWords = after.trim().split(/\s+/);
      if (afterWords.length > beforeWords.length + 3) {
        const sourceTokens = new Set(extractContentTokens(correctionAllowedSource));
        const newUngroundedWords = extractContentTokens(after).filter(
          (tok) => !sourceTokens.has(tok),
        );
        if (newUngroundedWords.length >= 2) {
          discardedIssues.push({
            code: "correction_adds_ungrounded_facts",
            path: `${basePath}.after`,
            detail: "Corrección descartada: agrega contenido no presente en los hechos ni en la respuesta.",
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
        discardedIssues.push({
          code: "correction_team_attribution_violation",
          path: `${basePath}.after`,
          detail: "Corrección descartada: convierte una atribución de equipo en logro individual.",
        });
        return;
      }
      if (hasOnlyTeamFacts && SOLO_INTENSIFIER.test(after)) {
        discardedIssues.push({
          code: "correction_team_attribution_violation",
          path: `${basePath}.after`,
          detail: "Corrección descartada: afirma autoría exclusiva con hechos de equipo.",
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

  // 3. referenceFactIds y referenceSentenceEn (si es dudosa, invalida toda la revisión)
  const validatedRefFactIds: string[] = [];
  if (!Array.isArray(parsed.referenceFactIds)) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds debe ser un arreglo.",
    });
  } else if (parsed.referenceFactIds.length > input.confirmedFacts.length) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds excede la cantidad de hechos confirmados.",
    });
  } else {
    const seenRefIds = new Set<string>();
    parsed.referenceFactIds.forEach((rawId, index) => {
      const path = `$.referenceFactIds[${index}]`;
      if (typeof rawId !== "string" || !factsById.has(rawId)) {
        fatalIssues.push({
          code: "reference_unknown_fact",
          path,
          detail: "referenceFactIds contiene un hecho que no fue enviado.",
        });
        return;
      }
      if (seenRefIds.has(rawId)) {
        fatalIssues.push({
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
    fatalIssues.push({
      code: "invalid_field",
      path: "$.referenceSentenceEn",
      detail: "referenceSentenceEn debe ser una cadena acotada sin caracteres de control.",
    });
  } else {
    validatedReference = rawReference.trim();
    if (hasInjectionArtifact(validatedReference)) {
      fatalIssues.push({
        code: "prompt_injection_artifact",
        path: "$.referenceSentenceEn",
        detail: "referenceSentenceEn contiene artefactos de inyección.",
      });
    }
    const refVisibleIssue = findDisallowedVisibleContent(validatedReference);
    if (refVisibleIssue !== null) {
      fatalIssues.push({
        code: "disallowed_visible_content",
        path: "$.referenceSentenceEn",
        detail: `referenceSentenceEn contiene contenido visible prohibido (${refVisibleIssue}).`,
      });
    }
    if (validatedReference.length > 0 && validatedRefFactIds.length === 0) {
      fatalIssues.push({
        code: "reference_missing_fact_link",
        path: "$.referenceFactIds",
        detail: "referenceSentenceEn debe vincularse al menos a un hecho confirmado enviado.",
      });
    }

    // Regla: sin métricas ni números inventados fuera de hechos confirmados.
    for (const num of extractNumericTokens(validatedReference)) {
      if (!allowedFactNumbers.has(num)) {
        fatalIssues.push({
          code: "reference_invented_metric",
          path: "$.referenceSentenceEn",
          detail: `La frase de referencia incluye un dato numérico ausente en los hechos confirmados: ${num}.`,
        });
      }
    }

    // Punto 5: nombres propios y términos técnicos deben existir en los hechos enviados (o pregunta).
    const ungroundedRefTerms = findUngroundedProperOrTechTerms(
      validatedReference,
      referenceAllowedSource,
    );
    for (const term of ungroundedRefTerms) {
      fatalIssues.push({
        code: "reference_invented_entity",
        path: "$.referenceSentenceEn",
        detail: `La frase de referencia introduce una entidad o término técnico no confirmado: ${term}.`,
      });
    }

    // Punto 6 y atribución: cada cláusula debe corresponder a un hecho de referenceFactIds y respetar el equipo.
    if (validatedReference.length > 0 && validatedRefFactIds.length > 0) {
      const referencedFacts = validatedRefFactIds.map((id) => factsById.get(id)!);
      const referencedSourceText = referencedFacts.map((fact) => fact.text).join(" ");
      const teamFacts = referencedFacts.filter((fact) => fact.attribution === "equipo");
      const selfFacts = referencedFacts.filter((fact) => fact.attribution === "yo");

      // Logros/premios/liderazgos de alto riesgo no presentes en los hechos referenciados.
      for (const rule of UNGROUNDED_ACHIEVEMENT_RULES) {
        if (rule.matchInOutput.test(validatedReference) && !rule.allowedInSource.test(referencedSourceText)) {
          fatalIssues.push({
            code: "reference_ungrounded_clause",
            path: "$.referenceSentenceEn",
            detail: `La frase de referencia añade un logro no respaldado (${rule.label}).`,
          });
        }
      }

      const clauses = splitReferenceClauses(validatedReference);
      for (const clause of clauses) {
        const clauseMatchesAnyReferencedFact = referencedFacts.some(
          (fact) => scoreFactAgainstEnglish(fact, clause) >= 1,
        );
        if (!clauseMatchesAnyReferencedFact) {
          fatalIssues.push({
            code: "reference_ungrounded_clause",
            path: "$.referenceSentenceEn",
            detail: "Una cláusula de la frase de referencia no corresponde a ningún hecho de referenceFactIds.",
          });
          break;
        }
      }

      if (teamFacts.length > 0) {
        if (SOLO_INTENSIFIER.test(validatedReference)) {
          fatalIssues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia usa expresiones de autoría exclusiva con hechos de equipo.",
          });
        }
        if (!COLLECTIVE_MARKER.test(validatedReference)) {
          fatalIssues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia omite atribución de equipo al referenciar hechos de equipo.",
          });
        } else if (selfFacts.length === 0 && SOLO_FIRST_PERSON_ACTION.test(validatedReference)) {
          fatalIssues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "La frase de referencia atribuye en singular al usuario hechos que son solo del equipo.",
          });
        } else if (selfFacts.length > 0) {
          for (const clause of clauses) {
            const teamScore = Math.max(0, ...teamFacts.map((fact) => scoreFactAgainstEnglish(fact, clause)));
            const selfScore = Math.max(0, ...selfFacts.map((fact) => scoreFactAgainstEnglish(fact, clause)));
            if (
              teamScore > 0 &&
              selfScore === 0 &&
              SOLO_FIRST_PERSON_ACTION.test(clause) &&
              !COLLECTIVE_MARKER.test(clause)
            ) {
              fatalIssues.push({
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

  // 4. nextTurnTip (contenido prohibido invalida toda la revisión)
  let validatedTip = "";
  if (!isCleanString(parsed.nextTurnTip, 5, TUTOR_LIMITS.maxTipChars)) {
    fatalIssues.push({
      code: "invalid_field",
      path: "$.nextTurnTip",
      detail: "nextTurnTip debe ser una cadena útil y acotada.",
    });
  } else {
    validatedTip = parsed.nextTurnTip.trim();
    if (hasInjectionArtifact(validatedTip)) {
      fatalIssues.push({
        code: "prompt_injection_artifact",
        path: "$.nextTurnTip",
        detail: "nextTurnTip contiene artefactos de inyección.",
      });
    }
    const tipVisibleIssue = findDisallowedVisibleContent(validatedTip);
    if (tipVisibleIssue !== null) {
      fatalIssues.push({
        code: "disallowed_visible_content",
        path: "$.nextTurnTip",
        detail: `nextTurnTip contiene contenido visible prohibido (${tipVisibleIssue}).`,
      });
    }
  }

  if (fatalIssues.length > 0) {
    return { ok: false, issues: Object.freeze(fatalIssues) };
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
    discardedIssues: Object.freeze(discardedIssues),
  };
}
