import {
  containsEmail,
  containsObviousAddress,
  containsPhoneNumber,
  containsUrlOrSocialLink,
} from "../cv/contact-filter.ts";
import { TUTOR_LIMITS } from "./limits.ts";
import { INPUT_CLOSE_TAG, INPUT_OPEN_TAG } from "./prompt.ts";
import { containsSocialHandle } from "./sanitize.ts";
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
const IDEA_KEYS = new Set(["factId", "evidenceFragment"]);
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

/** Palabras puramente gramaticales/funcionales admitidas al ajustar el idioma en una corrección. */
const CORRECTION_FUNCTION_WORDS = new Set([
  "a",
  "an",
  "the",
  "to",
  "of",
  "on",
  "in",
  "at",
  "for",
  "with",
  "by",
  "from",
  "into",
  "onto",
  "as",
  "about",
  "that",
  "this",
  "these",
  "those",
  "which",
  "who",
  "and",
  "or",
  "but",
  "so",
  "because",
  "since",
  "while",
  "when",
  "before",
  "after",
  "during",
  "than",
  "then",
  "i",
  "im",
  "ive",
  "id",
  "ill",
  "we",
  "were",
  "weve",
  "you",
  "youre",
  "he",
  "she",
  "it",
  "its",
  "they",
  "me",
  "us",
  "my",
  "our",
  "your",
  "their",
  "am",
  "is",
  "are",
  "was",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "dont",
  "didnt",
  "doesnt",
  "will",
  "would",
  "can",
  "could",
  "should",
  "may",
  "might",
  "must",
  "not",
  "no",
  "there",
  "here",
  "very",
  "more",
  "most",
  "also",
  "still",
  "already",
  "just",
  "only",
  "currently",
  "now",
  "recently",
  "previously",
  "together",
  "well",
  "up",
  "out",
  "off",
]);

/** Pares irregulares de verbos/palabras en inglés para reconocer variantes morfológicas en correcciones. */
const IRREGULAR_VARIANT_GROUPS: readonly (readonly string[])[] = [
  ["be", "am", "is", "are", "was", "were", "been", "being"],
  ["have", "has", "had", "having"],
  ["do", "does", "did", "done", "doing"],
  ["write", "writes", "wrote", "written", "writing"],
  ["build", "builds", "built", "building"],
  ["make", "makes", "made", "making"],
  ["run", "runs", "ran", "running"],
  ["go", "goes", "went", "gone", "going"],
  ["take", "takes", "took", "taken", "taking"],
  ["give", "gives", "gave", "given", "giving"],
  ["say", "says", "said", "saying"],
  ["see", "sees", "saw", "seen", "seeing"],
  ["find", "finds", "found", "finding"],
  ["keep", "keeps", "kept", "keeping"],
  ["send", "sends", "sent", "sending"],
  ["spend", "spends", "spent", "spending"],
  ["hold", "holds", "held", "holding"],
  ["lead", "leads", "led", "leading"],
  ["cut", "cuts", "cutting"],
  ["put", "puts", "putting"],
  ["set", "sets", "setting"],
  ["begin", "begins", "began", "begun", "beginning"],
  ["break", "breaks", "broke", "broken", "breaking"],
  ["choose", "chooses", "chose", "chosen", "choosing"],
  ["come", "comes", "came", "coming"],
  ["drive", "drives", "drove", "driven", "driving"],
  ["fall", "falls", "fell", "fallen", "falling"],
  ["grow", "grows", "grew", "grown", "growing"],
  ["know", "knows", "knew", "known", "knowing"],
  ["leave", "leaves", "left", "leaving"],
  ["lose", "loses", "lost", "losing"],
  ["meet", "meets", "met", "meeting"],
  ["pay", "pays", "paid", "paying"],
  ["read", "reads", "reading"],
  ["show", "shows", "showed", "shown", "showing"],
  ["speak", "speaks", "spoke", "spoken", "speaking"],
  ["tell", "tells", "told", "telling"],
  ["think", "thinks", "thought", "thinking"],
  ["understand", "understands", "understood", "understanding"],
  ["win", "wins", "won", "winning"],
  ["oversee", "oversees", "oversaw", "overseen", "overseeing"],
  ["query", "queries"],
  ["person", "people"],
];

/**
 * Sustituciones legítimas de colocación idiomática en inglés (vinculadas a la palabra en `before`).
 * No incluye verbos que cambien rol o alcance como `lead`, `manage`, `department`, `architect`.
 */
const LANGUAGE_ADJUSTMENT_SUBSTITUTIONS: Readonly<Record<string, readonly string[]>> = {
  put: ["add", "added", "adding", "create", "created", "creating", "place", "placed", "use", "used"],
  make: ["create", "created", "creating", "build", "built", "write", "wrote", "perform", "performed", "run", "ran"],
  made: ["created", "built", "wrote", "performed", "ran"],
  do: ["perform", "performed", "run", "ran", "handle", "handled", "make", "made"],
  did: ["performed", "ran", "handled", "made"],
  support: ["provide", "provided", "providing", "offer", "offered", "give", "gave", "handle", "handled", "assist", "assisted"],
  help: ["provide", "provided", "assist", "assisted", "support", "supported"],
  check: ["review", "reviewed", "reviewing", "verify", "verified", "inspect", "inspected", "monitor", "monitored"],
  checked: ["reviewed", "verified", "inspected", "monitored"],
  see: ["review", "reviewed", "check", "checked", "notice", "noticed"],
  fix: ["resolve", "resolved", "correct", "corrected", "address", "addressed", "solve", "solved"],
  fixed: ["resolved", "corrected", "addressed", "solved"],
  people: ["users", "user", "clients", "customers"],
  actually: ["currently", "presently"],
  big: ["large", "major"],
  fast: ["quick", "quickly", "faster"],
  say: ["explain", "explained", "describe", "described", "mention", "mentioned"],
  tell: ["explain", "explained", "describe", "described"],
  reduce: ["lower", "lowered", "cut", "decrease", "decreased", "improve", "improved"],
  reduced: ["lowered", "cut", "decreased", "improved"],
  work: ["working", "worked", "develop", "developed", "maintain", "maintained"],
};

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
  "therefore",
  "consequently",
  "furthermore",
  "moreover",
  "additionally",
  "meanwhile",
  "together",
  "working",
  "using",
  "adding",
  "building",
  "maintaining",
  "focusing",
  "handling",
  "collaborating",
  "last",
  "next",
  "every",
  "each",
  "over",
  "throughout",
  "within",
  "without",
  "overall",
  "specifically",
  "typically",
  "usually",
  "generally",
  "earlier",
  "eventually",
  "instead",
  "still",
  "even",
  "once",
  "until",
  "unless",
  "whereas",
  "though",
  "both",
  "many",
  "most",
  "several",
  "some",
  "one",
  "two",
  "three",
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
]);

/** Calendario cerrado (7 días y 12 meses): se compara en inglés contra su equivalente en español. */
const CALENDAR_PROPER_WORDS = new Set([
  "monday",
  "mondays",
  "tuesday",
  "tuesdays",
  "wednesday",
  "wednesdays",
  "thursday",
  "thursdays",
  "friday",
  "fridays",
  "saturday",
  "saturdays",
  "sunday",
  "sundays",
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

// Punto 2 (ronda 1): negación evaluada en la cláusula completa de la respuesta.
const CLAUSE_NEGATION_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|have\s+not|haven['’]t|has\s+not|hasn['’]t|had\s+not|hadn['’]t|was\s+not|wasn['’]t|were\s+not|weren['’]t|am\s+not|is\s+not|isn['’]t|are\s+not|aren['’]t|cannot|can['’]t|could\s+not|couldn['’]t|would\s+not|wouldn['’]t|will\s+not|won['’]t|never|failed\s+to|unable\s+to|refused\s+to|instead\s+of|rather\s+than)\b/i;

const NEGATIVE_FACT_MARKER_RE = /\b(?:no\s+|nunca|jam[aá]s|sin\s+)\b/i;

// Punto 7: intención, deseo, plan futuro o hipótesis en una idea no constituyen un logro comunicado.
const CLAUSE_INTENT_OR_HYPOTHESIS_RE =
  /\b(?:(?:want|wanted|wanting|hope|hoped|hoping|wish|wished|wishing|plan|planned|planning|intend|intended|intending|aim|aimed|aiming|expect|expected|expecting|would\s+like|['’]d\s+like|would\s+love|['’]d\s+love|eager|excited|willing|looking\s+forward)\s+to\b|(?:am|['’]m|are|['’]re|is|was|were)\s+(?:going|gonna|planning|hoping|trying|about)\s+to\b|gonna\b|would\s+(?:also\s+|probably\s+|likely\s+|eventually\s+|soon\s+)?[a-z]+\b|(?:could|might|will)\s+(?:also\s+|probably\s+|likely\s+|eventually\s+|soon\s+)?[a-z]+\b|(?:I|we|he|she|they)\s+may\s+[a-z]+\b|['’]ll\s+[a-z]+\b|['’]d\s+(?!been\b|had\b|[a-z]+ed\b)[a-z]+\b|if\s+I\s+(?:were|had|join|joined|get|got|could|would)\b|in\s+the\s+future\b|someday\b|hypothetically\b)/i;

// Punto 1 (ronda 2): determinación estricta del sujeto en la cláusula propia de la evidencia.
const LEADING_DISCOURSE_TRANSITIONS_RE =
  /^(?:(?:as\s+a\s+result|after\s+that|in\s+addition|in\s+that\s+project|for\s+that\s+project|at\s+work|working\s+together|together|therefore|consequently|furthermore|moreover|additionally|however|meanwhile|finally|currently|actually|recently|previously|initially|later|then|also|and|but|so),?\s+)+/i;

const LEADING_SUBORDINATORS_RE =
  /^(?:(?:while|when|because|after|before|although|though|whereas|since|until|unless|so\s+that),?\s+)+/i;

const THIRD_PARTY_SUBJECT_RE =
  /^(?:(?:my|a|an|the|another|one|our)\s+(?:colleague|coworker|co-worker|teammate|manager|boss|lead|tech\s+lead|supervisor|architect|friend|partner|contractor|vendor|client|intern|peer|other\s+(?:developer|engineer|person|member|team))|(?:he|she|they|someone(?:\s+else)?|somebody(?:\s+else)?|another\s+(?:person|developer|engineer|team)))\b/i;

const JOINT_SUBJECT_WITH_I_RE =
  /^(?:(?:[A-Z][a-z]{1,20}|(?:my|a|the|our)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend)|he|she|they)\s+and\s+I\b|I\s+and\s+(?:[A-Z][a-z]{1,20}|(?:my|a|the|our)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend)|he|she|they)\b)/;

const ASSISTING_OTHER_PERSON_RE =
  /^I(?:'ve|'d)?\s+(?:helped|help|assisted|assist|supported|support|watched|watch|saw|see|observed|observe|let|had|asked|told)\s+(?:[A-Z][a-z]{1,20}|(?:my|a|the|our)\s+(?:colleague|coworker|co-worker|teammate|manager|lead|partner|friend|team)|him|her|them)\s+(?:to\s+|in\s+)?[a-z]+/;

const STATIVE_PARTICIPLE_ADJECTIVES = new Set([
  "scattered",
  "repeated",
  "outdated",
  "delayed",
  "broken",
  "crowded",
  "overloaded",
  "unstructured",
  "blocked",
  "stuck",
  "deprecated",
  "corrupted",
  "fragmented",
  "duplicated",
  "misconfigured",
  "limited",
  "complicated",
  "focused",
  "involved",
  "based",
  "located",
  "tired",
  "nervous",
  "needed",
  "required",
  "expected",
  "missing",
  "failing",
]);

const PASSIVE_CLAUSE_RE =
  /\b(?:was|were|got|has\s+been|had\s+been|is\s+being|was\s+being)\s+([a-z]{3,}(?:ed|en|built|made|written|done|run|cut|put|sent|fixed|led|kept))\b/i;

const PASSIVE_BY_AGENT_RE = /\bby\s+[a-zA-Z]/;
const PASSIVE_BY_ME_RE = /\bby\s+me\b/i;
const PASSIVE_BY_TEAM_RE = /\bby\s+(?:the\s+team|my\s+team|our\s+team|us)\b/i;

const EXPLICIT_FIRST_PERSON_SUBJECT_RE = /^I(?:'ve|'m|'d|'ll|\s)/;
const EXPLICIT_FIRST_PERSON_SELF_DESCRIPTION_RE =
  /^my\s+(?:(?:main|primary|current|daily|core)\s+)?(?:focus|background|role|responsibilit(?:y|ies)|job|work|experience|specialty|area|strength)\b/i;
const EXPLICIT_COLLECTIVE_SUBJECT_RE = /^(?:we(?:'ve|'re|'d|'ll|\s)|(?:the|my|our)\s+team\b)/i;
const ANAPHORIC_OBJECT_SUBJECT_RE = /^(?:it|this|that)\s+[a-z]+/i;

const PROPER_NOUN_SUBJECT_RE = /^([A-Z][a-z]{1,20})\s+[a-z]+/;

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
  monday: /\b(monday|mondays|lunes)\b/i,
  mondays: /\b(monday|mondays|lunes)\b/i,
  tuesday: /\b(tuesday|tuesdays|martes)\b/i,
  tuesdays: /\b(tuesday|tuesdays|martes)\b/i,
  wednesday: /\b(wednesday|wednesdays|mi[eé]rcoles)\b/i,
  wednesdays: /\b(wednesday|wednesdays|mi[eé]rcoles)\b/i,
  thursday: /\b(thursday|thursdays|jueves)\b/i,
  thursdays: /\b(thursday|thursdays|jueves)\b/i,
  friday: /\b(friday|fridays|viernes)\b/i,
  fridays: /\b(friday|fridays|viernes)\b/i,
  saturday: /\b(saturday|saturdays|s[aá]bados?)\b/i,
  saturdays: /\b(saturday|saturdays|s[aá]bados?)\b/i,
  sunday: /\b(sunday|sundays|domingos?)\b/i,
  sundays: /\b(sunday|sundays|domingos?)\b/i,
  january: /\b(january|enero)\b/i,
  february: /\b(february|febrero)\b/i,
  march: /\b(march|marzo)\b/i,
  april: /\b(april|abril)\b/i,
  may: /\b(may|mayo)\b/i,
  june: /\b(june|junio)\b/i,
  july: /\b(july|julio)\b/i,
  august: /\b(august|agosto)\b/i,
  september: /\b(september|se(?:p)?tiembre)\b/i,
  october: /\b(october|octubre)\b/i,
  november: /\b(november|noviembre)\b/i,
  december: /\b(december|diciembre)\b/i,
};

/** Conceptos frecuentes ES->EN para medir correspondencia entre hechos en español y texto en inglés. */
const BILINGUAL_CONCEPT_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\b(latencia|tiempo\s+de\s+respuesta)\b/i, /\b(latency|response\s+times?)\b/i],
  [/\b(despliegues?|despleg\w*|deploy\w*|pipelines?|integraci[oó]n\s+continua|ci\/cd)\b/i, /\b(deploy\w*|releases?|pipelines?|continuous\s+integration|ci\/cd)\b/i],
  [/\b(incidentes?|incidencias?|ca[ií]das?|interrupci[oó]n|disponibilidad|uptime)\b/i, /\b(incidents?|outages?|downtime|uptime|availability|interruption)\b/i],
  [/\b(consultas?|lentas?)\b/i, /\b(quer(?:y|ies)|slow)\b/i],
  [/\b([ií]ndices?|base\s+de\s+datos|agregu[eé]|a[nñ]ad[ií])\b/i, /\b(index(?:es|ing)?|databases?|add(?:ed|ing)?)\b/i],
  [/\b(pagos?|facturaci[oó]n|cobros?)\b/i, /\b(payments?|billing|checkout)\b/i],
  [/\b(pruebas?|qa|regresi[oó]n|tests?|carga)\b/i, /\b(tests?|testing|qa|regression|load\s+tests?)\b/i],
  [/\b(seguridad|vulnerabilidades?|auditor[ií]a)\b/i, /\b(security|vulnerabilit(?:y|ies)|audits?)\b/i],
  [/\b(accesos?|permisos?|autenticaci[oó]n)\b/i, /\b(access|permissions?|auth\w*)\b/i],
  [/\b(migraci[oó]n|migr[eé]|migramos|monolito)\b/i, /\b(migrat\w*|monolith)\b/i],
  [/\b(monitoreo|alertas?|observabilidad|m[eé]tricas?|superviso)\b/i, /\b(monitor\w*|alerts?|observability|metrics?|oversee\w*)\b/i],
  [/\b(respaldos?|copias\s+de\s+seguridad)\b/i, /\b(backups?)\b/i],
  [/\b(tickets?|soporte|mesa\s+de\s+ayuda|atiendo)\b/i, /\b(tickets?|support|help\s*desk|handle\w*|provide\w*)\b/i],
  [/\b(tableros?|dashboards?|seguimiento)\b/i, /\b(dashboards?|tracking)\b/i],
  [/\b(reportes?|informes?|financieros?|nocturno)\b/i, /\b(reports?|financial|nightly)\b/i],
  [/\b(totales|consistencia|valid[eéo])\b/i, /\b(totals?|consistency|validat\w*)\b/i],
  [/\b(datos|hist[oó]ricos?|limpi[oó]|operaciones)\b/i, /\b(data|historical|clean\w*|operations?)\b/i],
  [/\b(error(?:es)?|fallos?|bugs?|defectos?)\b/i, /\b(errors?|failures?|bugs?|defects?)\b/i],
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
  [/\b(cre[eé]|constru[ií])\b/i, /\b(creat\w*|built|build\w*)\b/i],
  [/\b(revis[eéo])\b/i, /\b(review\w*|check\w*)\b/i],
  [/\b(equipo)\b/i, /\b(team)\b/i],
  [/\b(lunes)\b/i, /\b(mondays?)\b/i],
  [/\b(martes)\b/i, /\b(tuesdays?)\b/i],
  [/\b(mi[eé]rcoles)\b/i, /\b(wednesdays?)\b/i],
  [/\b(jueves)\b/i, /\b(thursdays?)\b/i],
  [/\b(viernes)\b/i, /\b(fridays?)\b/i],
  [/\b(s[aá]bados?)\b/i, /\b(saturdays?)\b/i],
  [/\b(domingos?)\b/i, /\b(sundays?)\b/i],
  [/\b(enero)\b/i, /\b(january)\b/i],
  [/\b(febrero)\b/i, /\b(february)\b/i],
  [/\b(marzo)\b/i, /\b(march)\b/i],
  [/\b(abril)\b/i, /\b(april)\b/i],
  [/\b(mayo)\b/i, /\b(may)\b/i],
  [/\b(junio)\b/i, /\b(june)\b/i],
  [/\b(julio)\b/i, /\b(july)\b/i],
  [/\b(agosto)\b/i, /\b(august)\b/i],
  [/\b(se(?:p)?tiembre)\b/i, /\b(september)\b/i],
  [/\b(octubre)\b/i, /\b(october)\b/i],
  [/\b(noviembre)\b/i, /\b(november)\b/i],
  [/\b(diciembre)\b/i, /\b(december)\b/i],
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

/** Punto 7: detecta enlaces, contactos, usuarios sociales, puntuaciones o niveles en texto visible. */
export function findDisallowedVisibleContent(text: string): string | null {
  if (
    RAW_SCHEME_URL_RE.test(text) ||
    MARKDOWN_LINK_RE.test(text) ||
    containsUrlOrSocialLink(text)
  ) {
    return "enlace no permitido";
  }
  if (
    containsEmail(text) ||
    containsPhoneNumber(text) ||
    containsObviousAddress(text) ||
    containsSocialHandle(text)
  ) {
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

function extractWordTokens(text: string): string[] {
  return stripAccents(text.toLowerCase())
    .replaceAll("'", "")
    .replaceAll("’", "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

function stemEnglishWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ied") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ing") && word.length > 5) {
    const base = word.slice(0, -3);
    return base.endsWith("e") ? base : base.replace(/(.)\1$/, "$1");
  }
  if (word.endsWith("ed") && word.length > 4) {
    const base = word.slice(0, -2);
    return base.replace(/(.)\1$/, "$1");
  }
  if (word.endsWith("es") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("s") && word.length > 3 && !word.endsWith("ss")) return word.slice(0, -1);
  if (word.endsWith("d") && word.length > 4 && word.endsWith("ed")) return word.slice(0, -1);
  return word;
}

function areMorphologicalVariants(a: string, b: string): boolean {
  if (a === b) return true;
  const stemA = stemEnglishWord(a);
  const stemB = stemEnglishWord(b);
  if (stemA === stemB && stemA.length >= 3) return true;
  if (
    (stemA.endsWith("e") && stemA.slice(0, -1) === stemB && stemB.length >= 3) ||
    (stemB.endsWith("e") && stemB.slice(0, -1) === stemA && stemA.length >= 3)
  ) {
    return true;
  }
  for (const group of IRREGULAR_VARIANT_GROUPS) {
    if (group.includes(a) && group.includes(b)) {
      return true;
    }
  }
  return false;
}

/**
 * Punto 2 (ronda 2): comprueba que toda palabra con significado añadida en `correction.after`
 * exista en `before`, en `answerText`, en los hechos confirmados o sea una variante lingüística
 * directa de lo que sustituye. Ante la duda, descarta solo esa corrección.
 */
function findUngroundedCorrectionWords(
  before: string,
  after: string,
  answerText: string,
  confirmedFacts: readonly TutorConfirmedFact[],
): string[] {
  const beforeWords = extractWordTokens(before);
  const afterWords = extractWordTokens(after);
  const answerWords = extractWordTokens(answerText);
  const factTokens = confirmedFacts.flatMap((fact) => extractWordTokens(fact.text));
  const combinedFactText = confirmedFacts.map((fact) => fact.text).join(" ");

  const ungrounded: string[] = [];

  for (const word of afterWords) {
    if (/^\d+$/.test(word) || CORRECTION_FUNCTION_WORDS.has(word)) {
      continue;
    }

    // 1. Presente o variante morfológica de una palabra en `before`.
    if (beforeWords.some((bw) => areMorphologicalVariants(word, bw))) {
      continue;
    }

    // 2. Presente o variante morfológica de una palabra en `answerText`.
    if (answerWords.some((aw) => areMorphologicalVariants(word, aw))) {
      continue;
    }

    // 3. Presente en los hechos confirmados (exacto, cognado >= 4 letras o concepto ES->EN).
    const groundedInFacts =
      factTokens.some(
        (ft) =>
          ft === word ||
          (ft.length >= 4 && word.length >= 4 && ft.slice(0, 4) === word.slice(0, 4)),
      ) ||
      BILINGUAL_CONCEPT_PAIRS.some(
        ([esRe, enRe]) => esRe.test(combinedFactText) && enRe.test(word),
      );
    if (groundedInFacts) {
      continue;
    }

    // 4. Sustitución idiomática legítima ligada a una palabra presente en `before`.
    const isAllowedAdjustment = beforeWords.some((bw) => {
      const allowed = LANGUAGE_ADJUSTMENT_SUBSTITUTIONS[bw];
      return allowed !== undefined && allowed.includes(word);
    });
    if (isAllowedAdjustment) {
      continue;
    }

    ungrounded.push(word);
  }

  return ungrounded;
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

interface ClauseSpan {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

interface SentenceClauseContext {
  readonly sentence: string;
  readonly subClauses: readonly ClauseSpan[];
  readonly matchedIndex: number;
  readonly overlappingIndices: readonly number[];
}

const LEADING_SUBORDINATE_COMMA_SPLIT_RE =
  /^(?:because|since|when|while|although|though|whereas|if|after|before)\s+[^,!?;]{3,140},\s+/i;

const CLAUSE_HAS_VERB_RE =
  /\b(?:am|is|are|was|were|be|been|being|have|has|had|do|does|did|can|could|will|would|should|may|might|must|fail(?:s|ed)?|take(?:s)?|took|caus(?:e|es|ed|ing)|lack(?:s|ed)?|need(?:s|ed)?|requir(?:e|es|ed)|happen(?:s|ed)?|occur(?:s|red)?|persist(?:s|ed)?|slow(?:s|ed)?|migrat(?:e|es|ed)|built|build(?:s)?|creat(?:e|es|ed)|add(?:s|ed)?|put|writ(?:e|es)|wrote|reduc(?:e|es|ed)|fix(?:es|ed)?|validat(?:e|es|ed)|handl(?:e|es|ed)|design(?:s|ed)?|develop(?:s|ed)?|maintain(?:s|ed)?|configur(?:e|es|ed)|automat(?:e|es|ed)|document(?:s|ed)?|review(?:s|ed)?|clean(?:s|ed)?|deploy(?:s|ed)?|redesign(?:s|ed)?)\b/i;

/**
 * Divide una oración en sub-cláusulas respetando subordinantes (`while`, `when`, `because`, `since`,
 * `after`, `before`, `although`, `whereas`), cláusulas subordinadas iniciales seguidas de coma y
 * coordinantes (`and`, `but`, `so`, `, which`) sin partir sujetos compuestos como «Ana and I».
 */
function splitSentenceIntoSubClauses(sentence: string, baseOffset: number): ClauseSpan[] {
  const splitPoints: number[] = [0];

  // 0. Cláusula subordinada inicial con verbo finito seguida de coma («Because X was slow, I added...»).
  const leadingSub = LEADING_SUBORDINATE_COMMA_SPLIT_RE.exec(sentence);
  if (leadingSub && CLAUSE_HAS_VERB_RE.test(leadingSub[0])) {
    splitPoints.push(leadingSub[0].length);
  }

  // 1. Subordinantes que siempre abren cláusula (`while`, `when`, `because`, `although`, `whereas`, `though`, `until`, `unless`, `so that`).
  for (const match of sentence.matchAll(
    /(?:,\s*|\s+)(?:while|when|because|although|though|whereas|until|unless|so\s+that)\s+/gi,
  )) {
    const idx = match.index ?? 0;
    if (idx > 0) splitPoints.push(idx);
  }

  // 1b. Cláusula relativa `, which ...` conservando `which` al inicio de la sub-cláusula.
  for (const match of sentence.matchAll(/,\s+(?=which\b)/gi)) {
    const idx = match.index ?? 0;
    if (idx > 0) splitPoints.push(idx);
  }

  // 2. `after` / `before` cuando abren cláusula con sujeto explícito (no sintagma nominal corto como "before the audit").
  for (const match of sentence.matchAll(
    /(?:,\s*|\s+)(?:after|before)\s+(?=(?:I(?:'ve|'m|'d)?\b|we\b|he\b|she\b|they\b|[A-Z][a-z]{1,20}\s+[a-z]+|(?:my|the|our)\s+(?:team|colleague|coworker|manager)\s+[a-z]+))/g,
  )) {
    const idx = match.index ?? 0;
    if (idx > 0) splitPoints.push(idx);
  }

  // 3. Coordinantes `and` / `but` / `so` con coma o abriendo nueva cláusula con sujeto + verbo,
  // evitando partir únicamente un sujeto compuesto sin coma al inicio («Ana and I migrated...»).
  const COMPOUND_SUBJECT_PREFIX_RE =
    /^(?:[A-Z][a-z]{1,20}|I|we|he|she|they|(?:my|a|an|the|our|another)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend|developer|engineer|person))$/i;
  for (const match of sentence.matchAll(
    /(?:,\s*(?:and|but|so)\s+|\s+(?:and|but|so)\s+(?=(?:I(?:'ve|'m|'d)?\b|we(?:'ve|'re|'d)?\b|he\b|she\b|they\b|it\b|my\b|our\b|the\s+team\b|people\b|users\b|[A-Z][a-z]{1,20}\s+[a-z]+)))/g,
  )) {
    const idx = match.index ?? 0;
    if (idx <= 0) continue;
    const token = match[0];
    if (!token.startsWith(",") && /\band\b/i.test(token)) {
      const prefix = stripLeadingConnectors(sentence.slice(0, idx).trim());
      if (COMPOUND_SUBJECT_PREFIX_RE.test(prefix)) {
        continue;
      }
    }
    splitPoints.push(idx);
  }

  const uniqueSorted = [...new Set(splitPoints)].sort((a, b) => a - b);
  const spans: ClauseSpan[] = [];
  for (let i = 0; i < uniqueSorted.length; i += 1) {
    const rawStart = uniqueSorted[i]!;
    const rawEnd = uniqueSorted[i + 1] ?? sentence.length;
    const slice = sentence.slice(rawStart, rawEnd);
    const leadingTrim = slice.length - slice.trimStart().length;
    const trimmed = slice.trim();
    if (trimmed.length === 0) continue;
    spans.push({
      text: trimmed,
      start: baseOffset + rawStart + leadingTrim,
      end: baseOffset + rawStart + leadingTrim + trimmed.length,
    });
  }
  return spans;
}

function isSentenceBoundaryPunctuation(text: string, index: number): boolean {
  const ch = text[index]!;
  if (ch === "!" || ch === "?" || ch === ";" || ch === "\n") return true;
  if (ch !== ".") return false;
  // Evita cortar en puntos internos de identificadores o decimales como `Node.js`, `Next.js`, `v1.0`.
  const next = text[index + 1];
  return next === undefined || /\s/.test(next);
}

/**
 * Localiza las oraciones y sub-cláusulas completas que contienen literalmente `evidenceFragment`
 * y selecciona las sub-cláusulas superpuestas para el hecho `linkedFact`.
 */
function findEvidenceClauseContexts(
  answerText: string,
  evidenceFragment: string,
  linkedFact: TutorConfirmedFact,
): SentenceClauseContext[] {
  const contexts: SentenceClauseContext[] = [];
  let searchFrom = 0;

  while (searchFrom <= answerText.length - evidenceFragment.length) {
    const idx = answerText.indexOf(evidenceFragment, searchFrom);
    if (idx < 0) break;

    let sentStart = idx;
    while (sentStart > 0) {
      if (isSentenceBoundaryPunctuation(answerText, sentStart - 1)) break;
      sentStart -= 1;
    }
    let sentEnd = idx + evidenceFragment.length;
    while (sentEnd < answerText.length) {
      if (isSentenceBoundaryPunctuation(answerText, sentEnd)) {
        sentEnd += 1;
        break;
      }
      sentEnd += 1;
    }

    const rawSentence = answerText.slice(sentStart, sentEnd);
    const leadTrim = rawSentence.length - rawSentence.trimStart().length;
    const sentenceOffset = sentStart + leadTrim;
    const sentence = rawSentence.trim();
    const subClauses = splitSentenceIntoSubClauses(sentence, sentenceOffset);

    const fragStart = idx;
    const fragEnd = idx + evidenceFragment.length;
    const overlapping = subClauses
      .map((span, index) => ({ span, index }))
      .filter(({ span }) => span.start < fragEnd && span.end > fragStart);

    if (overlapping.length > 0) {
      let best = overlapping[0]!;
      let bestScore = scoreFactAgainstEnglish(linkedFact, best.span.text);
      for (const candidate of overlapping.slice(1)) {
        const candidateScore = scoreFactAgainstEnglish(linkedFact, candidate.span.text);
        if (candidateScore >= bestScore) {
          best = candidate;
          bestScore = candidateScore;
        }
      }
      contexts.push({
        sentence,
        subClauses,
        matchedIndex: best.index,
        overlappingIndices: overlapping.map((item) => item.index),
      });
    }

    searchFrom = idx + 1;
  }

  return contexts;
}

function isClauseNegatedForFact(clause: string, fact: TutorConfirmedFact): boolean {
  if (NEGATIVE_FACT_MARKER_RE.test(fact.text)) {
    return false;
  }
  return CLAUSE_NEGATION_RE.test(clause);
}

const LEADING_INTRO_COMMA_PREFIX_RE =
  /^(?:(?:in|at|on|for|during|before|after|since|from|by|as|to|over|within|throughout|back\s+in|last|this|every|each|earlier|recently|currently|actually|previously|initially|finally|eventually|overall|specifically|typically|usually|generally|working|using|focusing|building|adding|maintaining)\b[^,!?;]{0,65}|(?:[a-z0-9-]+\s+){1,3}ago),\s+/i;

const LEADING_INTRO_NO_COMMA_RE =
  /^(?:(?:in|at|on|for|during|before|after|since|from|over|as)\s+(?:the\s+|my\s+|our\s+|that\s+|this\s+|a\s+|an\s+)?(?:[a-z0-9-]+\s+){1,4}|(?:last|this|every|each)\s+(?:year|month|week|quarter|sprint|role|job|project)\s+)(?=(?:I(?:'ve|'m|'d|'ll|\s)|we(?:'ve|'re|'d|'ll|\s)|(?:the|my|our)\s+team\b))/i;

const FINITE_CLAUSE_VERB_IN_PREFIX_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|never|not|was|were|is|are|migrated|built|created|wrote|added|reduced|fixed|managed|validated|handled|designed|developed)\b/i;

function stripLeadingConnectors(clause: string): string {
  let current = clause.replace(/^,\s*/, "").trim();
  for (let step = 0; step < 4; step += 1) {
    // 1. Transiciones discursivas fijas («As a result,», «Therefore,», «After that,», «Working together,», «so», «and»).
    const afterTransition = current.replace(LEADING_DISCOURSE_TRANSITIONS_RE, "").trim();
    if (afterTransition !== current) {
      current = afterTransition;
      continue;
    }
    // 2. Complementos iniciales con coma («Since 2021,», «In my last project,», «To resolve...,», «By adding...,»)
    // ANTES de quitar subordinantes sueltos (`since`, `after`, `before`).
    const commaMatch = LEADING_INTRO_COMMA_PREFIX_RE.exec(current);
    if (commaMatch && !FINITE_CLAUSE_VERB_IN_PREFIX_RE.test(commaMatch[1]!)) {
      current = current.slice(commaMatch[0].length).trim();
      continue;
    }
    // 3. Complementos iniciales sin coma («Last year I migrated...»).
    const noCommaMatch = LEADING_INTRO_NO_COMMA_RE.exec(current);
    if (noCommaMatch && !FINITE_CLAUSE_VERB_IN_PREFIX_RE.test(noCommaMatch[0])) {
      current = current.slice(noCommaMatch[0].length).trim();
      continue;
    }
    // 4. Subordinantes que abren cláusula («while ...», «because ...», «when ...», «since ...», «so that ...»).
    const afterSub = current.replace(LEADING_SUBORDINATORS_RE, "").trim();
    if (afterSub !== current) {
      current = afterSub;
      continue;
    }
    break;
  }
  return current;
}

function isActionPassiveClause(normalized: string): boolean {
  const match = PASSIVE_CLAUSE_RE.exec(normalized);
  if (!match) return false;
  const participle = match[1]!.toLowerCase();
  if (STATIVE_PARTICIPLE_ADJECTIVES.has(participle) && !PASSIVE_BY_AGENT_RE.test(normalized)) {
    return false;
  }
  return true;
}

type ReferenceClauseSubjectKind =
  | "solo_i"
  | "collective"
  | "descriptive_context"
  | "third_party_or_unknown";

const COORDINATED_VP_START_RE =
  /^(?:led|won|built|created|managed|designed|developed|reduced|increased|improved|delivered|launched|mentored|trained|supervised|received|earned|achieved|drove|grew|saved|cut|scaled|migrated|added|wrote|fixed|maintained|configured|monitored|monitor|manage|documented|validated|tested|reviewed|optimized|redesigned|deployed|handled|cleaned|released|automated|oversaw|helped|help|provide|provided)\b/i;

const DESCRIPTIVE_EXISTENTIAL_RE =
  /^there\s+(?:is|are|was|were|has\s+been|have\s+been|had\s+been)\b/i;

const DESCRIPTIVE_IMPERSONAL_IT_RE =
  /^it\s+(?:is|was|became|seemed|took|takes|had|has|required|requires|needed|needs|caused|causes|helped|helps|allowed|allows|enabled|enables|meant|means|kept|keeps)\b/i;

const DESCRIPTIVE_RELATIVE_WHICH_RE =
  /^which\s+(?:is|are|was|were|has|have|had|helps?|helped|allows?|allowed|enables?|enabled|keeps?|kept|makes?|made|means?|meant|causes?|caused|takes?|took|supports?|supported|prevents?|prevented|avoids?|avoided|protects?|protected)\b/i;

const DESCRIPTIVE_COPULAR_STATE_RE =
  /^(?:(?:the|a|an|this|that|these|those|my|our)\s+)?[a-z][a-z0-9'.-]*(?:\s+(?:of|in|on|for|with|to)?\s*[a-z][a-z0-9'.-]*){0,6}\s+(?:is|are|was|were|became|remained|seemed)\b/i;

const DESCRIPTIVE_PROBLEM_VERB_RE =
  /^(?:(?:the|a|an|this|that|these|those)\s+)?[a-z][a-z0-9'.-]*(?:\s+(?:of|in|on|for|with)?\s*[a-z][a-z0-9'.-]*){0,5}\s+(?:had|has|have|took|take(?:s)?|caus(?:e|es|ed)|fail(?:s|ed)?|lack(?:s|ed)?|need(?:s|ed)?|requir(?:e|es|ed)|depend(?:s|ed)?|contain(?:s|ed)?|exist(?:s|ed)?|occur(?:s|red)?|happen(?:s|ed)?|persist(?:s|ed)?|slow(?:s|ed)?\s+down)\b/i;

const PLUPERFECT_ACTION_RE =
  /^(?:[A-Z][a-z]{1,20})\s+(?:had|has|have)\s+([a-z]{3,}(?:ed|en|built|made|written|done|run|cut|put|sent|fixed|led|kept))\b/;

/**
 * Regla general: una cláusula con cosa/estado/contexto como sujeto (existencial, `it`, `which`,
 * copulativa sin pasiva de acción o verbo descriptivo de problema/estado) no atribuye un logro
 * a nadie y no exige `I` ni `we`.
 */
function isDescriptiveContextClause(normalized: string): boolean {
  if (isActionPassiveClause(normalized)) return false;
  const pluperfectMatch = PLUPERFECT_ACTION_RE.exec(normalized);
  if (pluperfectMatch && !STATIVE_PARTICIPLE_ADJECTIVES.has(pluperfectMatch[1]!.toLowerCase())) {
    return false;
  }
  if (
    DESCRIPTIVE_EXISTENTIAL_RE.test(normalized) ||
    DESCRIPTIVE_IMPERSONAL_IT_RE.test(normalized) ||
    DESCRIPTIVE_RELATIVE_WHICH_RE.test(normalized) ||
    DESCRIPTIVE_COPULAR_STATE_RE.test(normalized) ||
    DESCRIPTIVE_PROBLEM_VERB_RE.test(normalized)
  ) {
    return true;
  }
  return false;
}

function classifyReferenceClauseSubject(
  clause: string,
  previousSubjectKind: ReferenceClauseSubjectKind | null,
): ReferenceClauseSubjectKind {
  const normalized = stripLeadingConnectors(clause);

  // Pasiva con acción («The service was migrated», «Response time was reduced»): siempre exige agente válido.
  if (isActionPassiveClause(normalized)) {
    if (PASSIVE_BY_ME_RE.test(normalized)) return "solo_i";
    if (PASSIVE_BY_TEAM_RE.test(normalized)) return "collective";
    return "third_party_or_unknown";
  }

  if (JOINT_SUBJECT_WITH_I_RE.test(normalized)) {
    return "collective";
  }

  if (THIRD_PARTY_SUBJECT_RE.test(normalized) || ASSISTING_OTHER_PERSON_RE.test(normalized)) {
    return "third_party_or_unknown";
  }

  if (EXPLICIT_COLLECTIVE_SUBJECT_RE.test(normalized)) {
    return "collective";
  }

  if (
    EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(normalized) ||
    EXPLICIT_FIRST_PERSON_SELF_DESCRIPTION_RE.test(normalized)
  ) {
    if (COLLECTIVE_MARKER.test(normalized) && !SOLO_FIRST_PERSON_ACTION.test(normalized)) {
      return "collective";
    }
    return "solo_i";
  }

  // Cláusula relativa `which ...` que menciona explícitamente al equipo -> colectiva.
  if (/^which\b/i.test(normalized) && COLLECTIVE_MARKER.test(normalized)) {
    return "collective";
  }

  // Punto 4 + cláusula descriptiva: «Builds were taking too long» describe un estado con cosa como sujeto.
  if (isDescriptiveContextClause(normalized)) {
    return "descriptive_context";
  }

  // Nombre propio como sujeto de una acción atribuible («Ana migrated...», «Carlos built...»).
  const properMatch = PROPER_NOUN_SUBJECT_RE.exec(normalized);
  if (properMatch) {
    const firstWord = properMatch[1]!.toLowerCase();
    if (!COMMON_ENGLISH_SENTENCE_STARTERS.has(firstWord)) {
      return "third_party_or_unknown";
    }
  }

  if (
    previousSubjectKind &&
    (previousSubjectKind === "solo_i" || previousSubjectKind === "collective") &&
    COORDINATED_VP_START_RE.test(normalized)
  ) {
    return previousSubjectKind;
  }

  if (COLLECTIVE_MARKER.test(normalized)) {
    return "collective";
  }

  return "third_party_or_unknown";
}

function classifyIdeaSubClauseSubject(
  context: SentenceClauseContext,
  clauseIndex: number,
  attribution: TutorConfirmedFact["attribution"],
): "valid_agent" | "descriptive_context" | "invalid_subject" {
  const clause = context.subClauses[clauseIndex]!.text;
  const normalized = stripLeadingConnectors(clause);

  // Sujeto compuesto con otra persona ("Ana and I", "My colleague and I"): no es logro individual `yo`.
  if (JOINT_SUBJECT_WITH_I_RE.test(normalized)) {
    return attribution === "yo" ? "invalid_subject" : "valid_agent";
  }

  // Sujeto explícito de tercera persona ("My colleague...", "he...", "they...").
  if (THIRD_PARTY_SUBJECT_RE.test(normalized)) {
    return "invalid_subject";
  }

  // Verbo de ayuda/delegación/observación a otra persona ("I helped Ana migrate...").
  if (ASSISTING_OTHER_PERSON_RE.test(normalized)) {
    return "invalid_subject";
  }

  // Voz pasiva con acción ("The service was migrated by Ana" o pasiva sin agente "was migrated to Node.js").
  if (isActionPassiveClause(normalized)) {
    if (attribution === "yo") {
      return PASSIVE_BY_ME_RE.test(normalized) ? "valid_agent" : "invalid_subject";
    }
    return PASSIVE_BY_TEAM_RE.test(normalized) ? "valid_agent" : "invalid_subject";
  }

  if (attribution === "yo") {
    if (EXPLICIT_COLLECTIVE_SUBJECT_RE.test(normalized)) {
      return "invalid_subject";
    }
    if (
      EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(normalized) ||
      EXPLICIT_FIRST_PERSON_SELF_DESCRIPTION_RE.test(normalized)
    ) {
      return "valid_agent";
    }
    // Cláusula anafórica ("and it help reduce manual checks") precedida en la misma oración por `I ...`.
    if (ANAPHORIC_OBJECT_SUBJECT_RE.test(normalized) && clauseIndex > 0) {
      const prev = stripLeadingConnectors(context.subClauses[clauseIndex - 1]!.text);
      if (
        EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(prev) &&
        !ASSISTING_OTHER_PERSON_RE.test(prev) &&
        !JOINT_SUBJECT_WITH_I_RE.test(prev)
      ) {
        return "valid_agent";
      }
    }
    // Cláusula descriptiva de problema/estado/contexto con cosa como sujeto («Builds were slow»).
    if (isDescriptiveContextClause(normalized)) {
      return "descriptive_context";
    }
    // Sujeto por nombre propio en acción («Ana migrated...», «Carlos built...»).
    const properMatch = PROPER_NOUN_SUBJECT_RE.exec(normalized);
    if (properMatch && !COMMON_ENGLISH_SENTENCE_STARTERS.has(properMatch[1]!.toLowerCase())) {
      return "invalid_subject";
    }
    return "invalid_subject";
  }

  // attribution === "equipo": requiere sujeto o marca colectiva en cláusulas de acción; cláusula descriptiva es válida si acompaña al equipo.
  if (EXPLICIT_COLLECTIVE_SUBJECT_RE.test(normalized) || COLLECTIVE_MARKER.test(normalized)) {
    return "valid_agent";
  }
  if (EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(normalized)) {
    return "invalid_subject";
  }
  if (isDescriptiveContextClause(normalized)) {
    return "descriptive_context";
  }
  return "invalid_subject";
}

function hasThirdPartyOrUndeterminedSubject(
  context: SentenceClauseContext,
  attribution: TutorConfirmedFact["attribution"],
): boolean {
  const indices =
    context.overlappingIndices.length > 0 ? context.overlappingIndices : [context.matchedIndex];

  let hasValidAgent = false;
  let allDescriptive = true;

  for (const idx of indices) {
    const verdict = classifyIdeaSubClauseSubject(context, idx, attribution);
    if (verdict === "invalid_subject") {
      return true;
    }
    if (verdict === "valid_agent") {
      hasValidAgent = true;
      allDescriptive = false;
    }
  }

  if (hasValidAgent) return false;
  // Para hechos de equipo, se exige marca/sujeto colectivo en alguna cláusula de la evidencia.
  if (attribution === "equipo") return true;
  // Para hechos propios, una cláusula puramente descriptiva cuyo contenido coincide con el hecho no exige `I`.
  return !allDescriptive;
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

  for (const match of text.matchAll(/(?<![A-Za-z0-9])(?:\.NET|[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+|[#+]{1,2}|\/[A-Za-z0-9]+))(?![A-Za-z0-9])/g)) {
    const token = match[0].replace(/[.,;:!?]+$/, "");
    if (token.length >= 2 && !isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  for (const match of text.matchAll(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z]+[A-Z][A-Za-z0-9]*)\b/g)) {
    const token = match[0];
    if (!isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  for (const match of text.matchAll(/\b[A-Z]{2,}[A-Z0-9]*s?\b/g)) {
    const token = match[0];
    if (!isTermGroundedInSource(token, allowedSource)) {
      ungrounded.add(token);
    }
  }

  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const wordMatches = [...sentence.matchAll(/\b[A-Z][a-z][A-Za-z0-9'-]*\b/g)];
    for (const match of wordMatches) {
      const token = match[0];
      const lower = token.toLowerCase();
      if (ALLOWED_NON_ENTITY_PROPER_WORDS.has(lower)) continue;

      const atSentenceStart = (match.index ?? 0) === 0;
      // Punto 4: una palabra con mayúscula solo por iniciar la frase («Builds were...») no es entidad.
      // Punto 5: días y meses sí se comparan contra su equivalente en español aunque aparezcan al inicio.
      if (atSentenceStart && !CALENDAR_PROPER_WORDS.has(lower)) {
        continue;
      }

      if (!isTermGroundedInSource(token, allowedSource)) {
        ungrounded.add(token);
      }
    }
  }

  for (const rule of LOWERCASE_ENTITY_FALLBACKS) {
    if (rule.matchInOutput.test(text) && !rule.allowedInSource.test(allowedSource)) {
      ungrounded.add(rule.label);
    }
  }

  return [...ungrounded];
}

interface ReferenceSentenceGroup {
  readonly sentence: string;
  readonly clauses: readonly string[];
}

const REFERENCE_COORD_VERB_RE =
  /\s+and\s+(?=(?:I\b|we\b|the\s+team\b|our\s+team\b|my\s+team\b|led\b|won\b|built\b|created\b|managed\b|designed\b|developed\b|reduced\b|increased\b|improved\b|delivered\b|launched\b|mentored\b|trained\b|supervised\b|received\b|earned\b|achieved\b|drove\b|grew\b|saved\b|cut\b|scaled\b|migrated\b|added\b|wrote\b|fixed\b|maintained\b|configured\b|monitored\b|documented\b|validated\b|tested\b|reviewed\b|optimized\b|redesigned\b|deployed\b|handled\b|cleaned\b|released\b|automated\b|oversaw\b|had\b|help\w*\b))/gi;

const REFERENCE_EXPLICIT_SUBJECT_AFTER_AND_RE =
  /^\s+and\s+(?:I\b|we\b|the\s+team\b|our\s+team\b|my\s+team\b)/i;

/**
 * Punto 6: agrupa las cláusulas por oración anfitriona y evita partir pares de verbos coordinados
 * sin objeto intermedio («We built and launched the portal»).
 */
function splitReferenceSentenceGroups(text: string): ReferenceSentenceGroup[] {
  const sentences = text
    .split(/(?<=[.!?])\s+|;\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const groups: ReferenceSentenceGroup[] = [];
  for (const sentence of sentences) {
    const initialSegments: string[] = [];
    const leadingSub = LEADING_SUBORDINATE_COMMA_SPLIT_RE.exec(sentence);
    if (leadingSub && CLAUSE_HAS_VERB_RE.test(leadingSub[0])) {
      initialSegments.push(leadingSub[0].replace(/,\s*$/, "").trim());
      initialSegments.push(sentence.slice(leadingSub[0].length).trim());
    } else {
      initialSegments.push(sentence);
    }

    const clauses: string[] = [];
    for (const segment of initialSegments) {
      const primaryParts = segment
        .split(
          /,\s+(?=which\b)|,\s+(?:and|so|while|but|where)\s+|\s+(?:while|whereas|although|because|so\s+that|resulting\s+in|leading\s+to)\s+/i,
        )
        .map((part) => part.trim())
        .filter((part) => part.length > 0);

      for (const part of primaryParts) {
        const splitPoints: number[] = [0];
        for (const match of part.matchAll(REFERENCE_COORD_VERB_RE)) {
          const idx = match.index ?? 0;
          if (idx <= 0) continue;
          const left = part.slice(0, idx).trim();
          const leftWords = left.split(/\s+/).filter(Boolean);
          const hasExplicitSubjectRight = REFERENCE_EXPLICIT_SUBJECT_AFTER_AND_RE.test(
            part.slice(idx),
          );
          // Evita partir verbo compuesto que comparte sujeto y objeto («We built and launched...»).
          if (!hasExplicitSubjectRight && leftWords.length <= 2) {
            continue;
          }
          splitPoints.push(idx);
        }
        const sorted = [...new Set(splitPoints)].sort((a, b) => a - b);
        for (let i = 0; i < sorted.length; i += 1) {
          const slice = part.slice(sorted[i]!, sorted[i + 1] ?? part.length).trim();
          const cleaned = i > 0 ? slice.replace(/^and\s+/i, "").trim() : slice;
          if (cleaned.length > 0) clauses.push(cleaned);
        }
      }
    }

    if (clauses.length > 0) {
      groups.push({ sentence, clauses });
    }
  }

  return groups;
}

const ANAPHORIC_REFERENCE_PRONOUN_RE = /\b(?:it|them|this|that|these|those|they)\b/i;

function isContinuationOrPronounClause(clause: string, clauseIndexInSentence: number): boolean {
  if (clauseIndexInSentence === 0) return false;
  const normalized = stripLeadingConnectors(clause);
  if (COORDINATED_VP_START_RE.test(normalized)) return true;
  if (/^which\b/i.test(normalized)) return true;
  if (ANAPHORIC_REFERENCE_PRONOUN_RE.test(normalized)) return true;
  return false;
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
  const allowedCorrectionNumbers = buildAllowedNumericSet([...allFactTexts, input.answerText]);
  // Bloqueante 6: la pregunta nunca respalda hechos ni entidades en correcciones o referencia.
  const correctionAllowedSource = `${allFactTexts.join(" ")} ${input.answerText}`;

  // 1. communicatedIdeas (el modelo solo devuelve {factId, evidenceFragment}; el servidor pone el hecho confirmado)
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
          detail: "Idea descartada por estructura inválida (el modelo no puede enviar texto libre en idea).",
        });
        return;
      }

      const { factId, evidenceFragment } = rawItem;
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

      if (!isCleanString(evidenceFragment, 2, TUTOR_LIMITS.maxEvidenceChars)) {
        discardedIssues.push({
          code: "invalid_field",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada por evidencia inválida.",
        });
        return;
      }
      if (hasInjectionArtifact(evidenceFragment)) {
        fatalIssues.push({
          code: "prompt_injection_artifact",
          path: basePath,
          detail: "La idea contiene artefactos de inyección.",
        });
        return;
      }
      const visibleIssue = findDisallowedVisibleContent(evidenceFragment);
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
      const contexts = findEvidenceClauseContexts(input.answerText, evidenceFragment, linkedFact);
      if (contexts.length === 0) {
        discardedIssues.push({
          code: "idea_evidence_not_literal",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: no se localizó la cláusula de la evidencia.",
        });
        return;
      }

      // Correspondencia entre evidencia/sub-cláusula y el hecho vinculado.
      const bestLinkedScore = Math.max(
        scoreFactAgainstEnglish(linkedFact, evidenceFragment),
        ...contexts.map((ctx) =>
          scoreFactAgainstEnglish(linkedFact, ctx.subClauses[ctx.matchedIndex]!.text),
        ),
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

      // Negación evaluada en las sub-cláusulas superpuestas a la evidencia.
      const nonNegatedContexts = contexts.filter((ctx) => {
        const indices = ctx.overlappingIndices.length > 0 ? ctx.overlappingIndices : [ctx.matchedIndex];
        return indices.every((idx) => !isClauseNegatedForFact(ctx.subClauses[idx]!.text, linkedFact));
      });
      if (nonNegatedContexts.length === 0) {
        discardedIssues.push({
          code: "idea_negated_in_clause",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: la cláusula completa en la respuesta niega la acción.",
        });
        return;
      }

      // Punto 7: intención, deseo, plan futuro o hipótesis («I want to...», «I would...», «I am going to...», «I hope to...») no son logros.
      const factualContexts = nonNegatedContexts.filter((ctx) => {
        const indices = ctx.overlappingIndices.length > 0 ? ctx.overlappingIndices : [ctx.matchedIndex];
        return indices.every((idx) => !CLAUSE_INTENT_OR_HYPOTHESIS_RE.test(ctx.subClauses[idx]!.text));
      });
      if (factualContexts.length === 0) {
        discardedIssues.push({
          code: "idea_hypothetical_or_intent",
          path: `${basePath}.evidenceFragment`,
          detail: "Idea descartada: expresa intención, deseo o hipótesis en lugar de un hecho realizado.",
        });
        return;
      }

      // Sujeto determinado en la propia cláusula del verbo de la evidencia (respetando cláusulas descriptivas de estado/problema).
      const validSubjectContexts = factualContexts.filter(
        (ctx) => !hasThirdPartyOrUndeterminedSubject(ctx, linkedFact.attribution),
      );
      if (validSubjectContexts.length === 0) {
        discardedIssues.push({
          code:
            linkedFact.attribution === "equipo"
              ? "idea_attribution_mismatch"
              : "idea_third_party_subject",
          path: `${basePath}.evidenceFragment`,
          detail:
            linkedFact.attribution === "equipo"
              ? "Idea descartada: un hecho de equipo requiere atribución colectiva en su cláusula."
              : "Idea descartada: el sujeto de la cláusula es ajeno o indeterminado para un hecho propio.",
        });
        return;
      }

      seenIdeaFactIds.add(factId);
      validatedIdeas.push(
        Object.freeze({
          factId,
          // Bloqueante 5: muestra el texto literal del hecho confirmado vinculado, nunca texto libre del modelo.
          idea: linkedFact.text,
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

      const ungroundedTerms = findUngroundedProperOrTechTerms(after, correctionAllowedSource);
      if (ungroundedTerms.length > 0) {
        discardedIssues.push({
          code: "correction_invented_entity",
          path: `${basePath}.after`,
          detail: `Corrección descartada: añade entidades ausentes (${ungroundedTerms.join(", ")}).`,
        });
        return;
      }

      // Punto 2 (ronda 2): las palabras con significado añadidas en `after` deben existir en
      // la respuesta, en los hechos confirmados o ser variantes idiomáticas de `before`.
      const ungroundedWords = findUngroundedCorrectionWords(
        before,
        after,
        input.answerText,
        input.confirmedFacts,
      );
      if (ungroundedWords.length > 0) {
        discardedIssues.push({
          code: "correction_adds_ungrounded_facts",
          path: `${basePath}.after`,
          detail: `Corrección descartada: introduce contenido no presente en hechos ni respuesta (${ungroundedWords.join(", ")}).`,
        });
        return;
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

  // 3. referenceFactIds y referenceSentenceEn
  // Punto 1 y 2: errores de tipo/esquema son fatales (reintento); una referencia que no se puede
  // comprobar se omite (`referenceSentenceEn: null`, `referenceOmitted: true`) sin invalidar el resto.
  const validatedRefFactIds: string[] = [];
  const referenceDiscardIssues: ValidationIssue[] = [];
  let referenceSchemaError = false;

  if (!Array.isArray(parsed.referenceFactIds)) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds debe ser un arreglo.",
    });
    referenceSchemaError = true;
  } else if (parsed.referenceFactIds.length > input.confirmedFacts.length) {
    fatalIssues.push({
      code: "invalid_schema",
      path: "$.referenceFactIds",
      detail: "referenceFactIds excede la cantidad de hechos confirmados.",
    });
    referenceSchemaError = true;
  } else {
    const seenRefIds = new Set<string>();
    parsed.referenceFactIds.forEach((rawId, index) => {
      const path = `$.referenceFactIds[${index}]`;
      if (typeof rawId !== "string") {
        fatalIssues.push({
          code: "invalid_schema",
          path,
          detail: "referenceFactIds debe contener cadenas.",
        });
        referenceSchemaError = true;
        return;
      }
      if (!factsById.has(rawId)) {
        referenceDiscardIssues.push({
          code: "reference_unknown_fact",
          path,
          detail: "Referencia omitida: referenceFactIds contiene un hecho que no fue enviado.",
        });
        return;
      }
      if (seenRefIds.has(rawId)) {
        referenceDiscardIssues.push({
          code: "reference_duplicate_fact",
          path,
          detail: "Referencia omitida: referenceFactIds contiene identificadores repetidos.",
        });
        return;
      }
      seenRefIds.add(rawId);
      validatedRefFactIds.push(rawId);
    });
  }

  const rawReference = parsed.referenceSentenceEn;
  let validatedReference: string | null = null;
  let referenceOmitted = false;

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
    referenceSchemaError = true;
  } else if (!referenceSchemaError) {
    const candidateRef = rawReference.trim();
    if (candidateRef.length === 0) {
      referenceOmitted = true;
    } else {
      if (hasInjectionArtifact(candidateRef)) {
        referenceDiscardIssues.push({
          code: "prompt_injection_artifact",
          path: "$.referenceSentenceEn",
          detail: "Referencia omitida: contiene artefactos de inyección.",
        });
      }
      const refVisibleIssue = findDisallowedVisibleContent(candidateRef);
      if (refVisibleIssue !== null) {
        referenceDiscardIssues.push({
          code: "disallowed_visible_content",
          path: "$.referenceSentenceEn",
          detail: `Referencia omitida: contiene contenido visible prohibido (${refVisibleIssue}).`,
        });
      }
      if (validatedRefFactIds.length === 0) {
        referenceDiscardIssues.push({
          code: "reference_missing_fact_link",
          path: "$.referenceFactIds",
          detail: "Referencia omitida: debe vincularse al menos a un hecho confirmado enviado.",
        });
      }

      const referencedFacts = validatedRefFactIds.map((id) => factsById.get(id)!);
      const referencedFactTexts = referencedFacts.map((fact) => fact.text);
      const referencedSourceText = referencedFactTexts.join(" ");
      const allowedReferencedNumbers = buildAllowedNumericSet(referencedFactTexts);

      for (const num of extractNumericTokens(candidateRef)) {
        if (!allowedReferencedNumbers.has(num)) {
          referenceDiscardIssues.push({
            code: "reference_invented_metric",
            path: "$.referenceSentenceEn",
            detail: `Referencia omitida: incluye un dato numérico ausente en los hechos referenciados (${num}).`,
          });
        }
      }

      const ungroundedRefTerms = findUngroundedProperOrTechTerms(candidateRef, referencedSourceText);
      for (const term of ungroundedRefTerms) {
        referenceDiscardIssues.push({
          code: "reference_invented_entity",
          path: "$.referenceSentenceEn",
          detail: `Referencia omitida: introduce una entidad o término no confirmado (${term}).`,
        });
      }

      if (referencedFacts.length > 0) {
        const teamFacts = referencedFacts.filter((fact) => fact.attribution === "equipo");

        for (const rule of UNGROUNDED_ACHIEVEMENT_RULES) {
          if (rule.matchInOutput.test(candidateRef) && !rule.allowedInSource.test(referencedSourceText)) {
            referenceDiscardIssues.push({
              code: "reference_ungrounded_clause",
              path: "$.referenceSentenceEn",
              detail: `Referencia omitida: añade un logro no respaldado (${rule.label}).`,
            });
          }
        }

        if (teamFacts.length > 0 && SOLO_INTENSIFIER.test(candidateRef)) {
          referenceDiscardIssues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "Referencia omitida: usa expresiones de autoría exclusiva con hechos de equipo.",
          });
        }

        const sentenceGroups = splitReferenceSentenceGroups(candidateRef);
        const clauseRecords: Array<{
          readonly clause: string;
          readonly subjectKind: ReferenceClauseSubjectKind;
          readonly bestFacts: readonly TutorConfirmedFact[];
        }> = [];

        let previousSubjectKind: ReferenceClauseSubjectKind | null = null;
        let ungroundedClauseFound = false;

        for (const group of sentenceGroups) {
          const sentenceScores = referencedFacts.map((fact) => ({
            fact,
            score: scoreFactAgainstEnglish(fact, group.sentence),
          }));
          const sentenceMaxScore = Math.max(0, ...sentenceScores.map((item) => item.score));
          const sentenceBestFacts = sentenceScores
            .filter((item) => item.score === sentenceMaxScore && sentenceMaxScore >= 1)
            .map((item) => item.fact);

          for (let ci = 0; ci < group.clauses.length; ci += 1) {
            const clause = group.clauses[ci]!;
            const scores = referencedFacts.map((fact) => ({
              fact,
              score: scoreFactAgainstEnglish(fact, clause),
            }));
            const maxScore = Math.max(0, ...scores.map((item) => item.score));

            let bestFacts: readonly TutorConfirmedFact[];
            if (maxScore >= 1) {
              bestFacts = scores.filter((item) => item.score === maxScore).map((item) => item.fact);
            } else if (
              isContinuationOrPronounClause(clause, ci) &&
              sentenceBestFacts.length > 0
            ) {
              // Punto 6: cláusula de continuación o pronombre evaluada junto con su oración anfitriona.
              bestFacts = sentenceBestFacts;
            } else {
              referenceDiscardIssues.push({
                code: "reference_ungrounded_clause",
                path: "$.referenceSentenceEn",
                detail: "Referencia omitida: una cláusula no corresponde a ningún hecho de referenceFactIds.",
              });
              ungroundedClauseFound = true;
              break;
            }

            const subjectKind = classifyReferenceClauseSubject(
              clause,
              previousSubjectKind,
            );
            clauseRecords.push({ clause, subjectKind, bestFacts });
            if (subjectKind === "solo_i" || subjectKind === "collective") {
              previousSubjectKind = subjectKind;
            }
          }
          if (ungroundedClauseFound) break;
        }

        for (const record of clauseRecords) {
          if (record.subjectKind === "descriptive_context") {
            continue;
          }

          const allTeam = record.bestFacts.every((fact) => fact.attribution === "equipo");
          const allSelf = record.bestFacts.every((fact) => fact.attribution === "yo");

          if (allTeam) {
            if (record.subjectKind !== "collective") {
              referenceDiscardIssues.push({
                code: "reference_team_attribution_violation",
                path: "$.referenceSentenceEn",
                detail: "Referencia omitida: una cláusula de hecho de equipo no conserva atribución colectiva.",
              });
              break;
            }
          } else if (allSelf) {
            if (record.subjectKind === "solo_i") {
              continue;
            }
            referenceDiscardIssues.push({
              code: "reference_team_attribution_violation",
              path: "$.referenceSentenceEn",
              detail: "Referencia omitida: una cláusula de hecho propio no conserva sujeto individual (`I`).",
            });
            break;
          } else if (record.subjectKind === "third_party_or_unknown") {
            referenceDiscardIssues.push({
              code: "reference_team_attribution_violation",
              path: "$.referenceSentenceEn",
              detail: "Referencia omitida: la cláusula usa un sujeto ajeno o indeterminado.",
            });
            break;
          }
        }

        if (teamFacts.length > 0 && !COLLECTIVE_MARKER.test(candidateRef)) {
          referenceDiscardIssues.push({
            code: "reference_team_attribution_violation",
            path: "$.referenceSentenceEn",
            detail: "Referencia omitida: omite atribución de equipo al referenciar hechos de equipo.",
          });
        }
      }

      if (referenceDiscardIssues.length > 0) {
        discardedIssues.push(...referenceDiscardIssues);
        validatedReference = null;
        validatedRefFactIds.length = 0;
        referenceOmitted = true;
      } else {
        validatedReference = candidateRef;
        referenceOmitted = false;
      }
    }
  }

  // 4. nextTurnTip
  // Punto 1: tipo inválido es error de esquema; un consejo dudoso o con contenido prohibido se omite
  // (`nextTurnTip: null`, `tipOmitted: true`) sin invalidar la revisión ni provocar reintento.
  let validatedTip: string | null = null;
  let tipOmitted = false;
  if (
    typeof parsed.nextTurnTip !== "string" ||
    DISALLOWED_CONTROL_CHARS.test(parsed.nextTurnTip) ||
    parsed.nextTurnTip.trim().length > TUTOR_LIMITS.maxTipChars
  ) {
    fatalIssues.push({
      code: "invalid_field",
      path: "$.nextTurnTip",
      detail: "nextTurnTip debe ser una cadena acotada sin caracteres de control.",
    });
  } else {
    const candidateTip = parsed.nextTurnTip.trim();
    const tipIssues: ValidationIssue[] = [];
    if (candidateTip.length < 5) {
      tipIssues.push({
        code: "invalid_field",
        path: "$.nextTurnTip",
        detail: "Consejo omitido: es demasiado corto para aportar orientación útil.",
      });
    } else {
      if (hasInjectionArtifact(candidateTip)) {
        tipIssues.push({
          code: "prompt_injection_artifact",
          path: "$.nextTurnTip",
          detail: "Consejo omitido: contiene artefactos de inyección.",
        });
      }
      const tipVisibleIssue = findDisallowedVisibleContent(candidateTip);
      if (tipVisibleIssue !== null) {
        tipIssues.push({
          code: "disallowed_visible_content",
          path: "$.nextTurnTip",
          detail: `Consejo omitido: contiene contenido visible prohibido (${tipVisibleIssue}).`,
        });
      }
    }
    if (tipIssues.length > 0) {
      discardedIssues.push(...tipIssues);
      validatedTip = null;
      tipOmitted = true;
    } else {
      validatedTip = candidateTip;
      tipOmitted = false;
    }
  }

  if (fatalIssues.length > 0) {
    return { ok: false, issues: Object.freeze(fatalIssues) };
  }

  const hasUsefulContent =
    validatedIdeas.length > 0 ||
    validatedCorrections.length > 0 ||
    !referenceOmitted ||
    !tipOmitted;

  return {
    ok: true,
    hasUsefulContent,
    review: Object.freeze({
      communicatedIdeas: Object.freeze(validatedIdeas),
      corrections: Object.freeze(validatedCorrections),
      referenceSentenceEn: validatedReference,
      referenceFactIds: Object.freeze(validatedRefFactIds),
      referenceOmitted,
      nextTurnTip: validatedTip,
      tipOmitted,
    }),
    discardedIssues: Object.freeze(discardedIssues),
  };
}
