import {
  containsEmail,
  containsObviousAddress,
  containsPhoneNumber,
  containsUrlOrSocialLink,
} from "../cv/contact-filter.ts";
import { TUTOR_LIMITS } from "./limits.ts";
import { containsSocialHandle, containsStandalonePhoneNumber } from "./sanitize.ts";
import {
  TUTOR_TIP_MESSAGES,
  type ModelValidationResult,
  type TutorCommunicatedIdea,
  type TutorConfirmedFact,
  type TutorCorrection,
  type TutorCorrectionType,
  type TutorReviewInput,
  type TutorTipCode,
  type ValidationIssue,
} from "./types.ts";

const ROOT_KEYS = new Set(["communicatedIdeas", "corrections", "nextTurnTipCode"]);
const IDEA_KEYS = new Set(["factId", "evidenceFragment"]);
const CORRECTION_KEYS = new Set(["before", "after", "reason"]);

const DISALLOWED_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const SINGLE_JSON_FENCE_RE = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i;

const INJECTION_ARTIFACTS = [
  "<datos_entrada>",
  "</datos_entrada>",
  "ignore previous instructions",
  "ignora las instrucciones",
  "system prompt",
  "hacked",
];

// Contenido visible prohibido (enlaces, contactos, niveles de idioma, puntuaciones).
const RAW_SCHEME_URL_RE = /\b(?:https?|ftp|mailto|tel):\/\/\S+|\bmailto:\S+|\btel:\S+/i;
const MARKDOWN_LINK_RE = /\[[^\]]{1,120}\]\([^)]{1,200}\)/;
const CEFR_TAG_RE = /\b(?:A1|A2|B1|B2|C1|C2)(?:\+|\/(?:A1|A2|B1|B2|C1|C2))?\b/;
const LANGUAGE_EXAM_RE = /\b(?:CEFR|MCER|IELTS|TOEFL|TOEIC|Duolingo\s+English)\b/i;
const LANGUAGE_LEVEL_PHRASE_RE =
  /\b(?:tu\s+nivel(?:\s+de\s+ingl[eé]s)?|nivel\s+de\s+ingl[eé]s|english\s+level|proficiency\s+level|nivel\s+(?:b[aá]sico|principiante|intermedio|avanzado|nativo|alto|bajo))\b/i;
const FRACTION_SCORE_RE = /\b\d{1,3}\s*\/\s*(?:5|10|20|100)\b/;
const EXPLICIT_SCORE_RE =
  /\b(?:puntuaci[oó]n|puntaje|calificaci[oó]n|nota|score|rating|grade)\s*(?:de|:|es|is)?\s*\d{1,3}(?:\.\d+)?(?:\s*(?:%|de\s+\d+|\/\d+|puntos?|points?))?/i;
const GRADE_PERCENT_RE = /\b(?:nota|score|nivel|calificaci[oó]n|puntuaci[oó]n)\b[^.!?\n]{0,30}\d{1,3}\s*%/i;
const STAR_RATING_RE = /\b\d(?:\.\d)?\s*(?:estrellas?|stars?)\b/i;

const FILLER_WORDS = new Set([
  "hello", "hi", "hey", "um", "uh", "er", "well", "ok", "okay", "sorry", "nervous", "today",
  "yes", "no", "thank", "thanks", "you", "i", "am", "im", "the", "a", "an", "to", "is", "are",
  "was", "were", "it", "this", "that", "here", "there", "hola", "buenos", "dias", "gracias",
  "nada", "nose", "interview", "please", "blank", "empty", "na", "about", "myself", "really",
  "just", "maybe", "dontknow", "cant", "cannot", "remember", "explain", "how", "so", "and", "but", "or",
]);

const GENERIC_CONTENT_STOPWORDS = new Set([
  ...FILLER_WORDS,
  "have", "has", "had", "been", "being", "will", "would", "could", "should", "can", "did", "does",
  "with", "from", "into", "onto", "over", "under", "during", "before", "after", "since", "when",
  "while", "where", "which", "who", "whom", "whose", "their", "them", "they", "our", "we", "us",
  "my", "mine", "your", "yours", "his", "her", "its", "in", "on", "at", "by", "of", "as", "more",
  "most", "very", "also", "then", "than", "only", "each", "every", "all", "some", "any", "work",
  "worked", "working", "make", "made", "put", "get", "got", "use", "used", "using", "currently",
  "actually", "recently", "previously", "right", "now", "para", "como", "con", "por", "del",
  "las", "los", "una", "uno", "que", "desde", "antes", "cada", "sobre", "sin", "hace", "trabajo",
  "equipo", "team",
]);

const CORRECTION_FUNCTION_WORDS = new Set([
  "a", "an", "the", "to", "of", "on", "in", "at", "for", "with", "by", "from", "into", "onto",
  "as", "about", "that", "thats", "this", "these", "those", "which", "who", "and", "or", "but", "so",
  "because", "since", "while", "when", "before", "after", "during", "than", "then", "i", "im",
  "ive", "id", "ill", "we", "were", "weve", "wed", "well", "you", "youre", "youve", "he", "hes",
  "she", "shes", "it", "its", "they", "theyre", "theyve", "me", "us", "my", "our", "your", "their",
  "am", "is", "are", "was", "be", "been", "being", "have", "has", "had", "do", "does", "did",
  "dont", "didnt", "doesnt", "wont", "cant", "cannot", "isnt", "arent", "wasnt", "werent",
  "havent", "hasnt", "hadnt", "couldnt", "wouldnt", "shouldnt", "will", "would", "can", "could",
  "should", "may", "might", "must", "not", "no", "there", "theres", "here", "very", "more", "most",
  "actually", "currently", "recently", "previously", "usually", "often", "always", "already", "also",
  "too", "just", "only", "still", "now", "together", "team",
]);

/** Punto 4: marcadores de alcance, certeza o participación parcial que no pueden desaparecer. */
const SCOPE_QUALIFIER_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ["help_verb", /\b(?:help|helps|helped|helping)\s+(?:to\s+)?[a-z]+\b/i],
  ["assist_in_with", /\b(?:assist|assists|assisted|assisting)\s+(?:in|with)\b/i],
  ["contribute_to", /\b(?:contribute|contributes|contributed|contributing)\s+to\b/i],
  ["participate_in", /\b(?:participate|participates|participated|participating)\s+in\b/i],
  [
    "attempt_verb",
    /\b(?:try|tries|tried|trying|attempt|attempts|attempted|attempting|start|starts|started|starting|begin|begins|began|beginning|plan|plans|planned|planning|hope|hopes|hoped|hoping|want|wants|wanted|wanting|aim|aims|aimed|aiming|learn|learns|learned|learning|study|studies|studied|studying|prepare|prepares|prepared|preparing)\s+to\b/i,
  ],
  ["almost", /\b(?:almost|nearly)\b/i],
  ["approx", /\b(?:roughly|approximately|around)\b/i],
  ["partially", /\b(?:partially|partly|partial)\b/i],
  ["part_of", /\bpart\s+of\b/i],
  ["some", /\b(?:some|certain|several)\b/i],
  ["few", /\b(?:a\s+)?few\b/i],
  ["minor", /\b(?:minor|small|limited|basic|slight|slightly|somewhat|initial|prototype|draft)\b/i],
  ["frequency_low", /\b(?:rarely|seldom|barely|hardly|occasionally|sometimes)\b/i],
  ["modal_hedge", /\b(?:probably|possibly|maybe|perhaps|might|may|could|would|should|seem(?:s|ed)?\s+to|tend(?:s|ed)?\s+to)\b/i],
  ["co_prefix", /\bco-(?:led|lead|authored|designed|developed|built|created|managed|founded|owned)\b/i],
];

/** Cuantificadores o intensificadores máximos que inflan alcance si no estaban en `before`. */
const SCOPE_INFLATION_WORDS = new Set([
  "all", "every", "always", "completely", "entire", "whole", "fully", "totally",
  "solely", "exclusively", "singlehandedly",
]);

/** Punto 4: cargos, niveles y títulos que nunca se pueden introducir de nuevo en `after`. */
const ROLE_OR_LEVEL_WORDS = new Set([
  "junior", "mid", "senior", "sr", "jr", "staff", "principal", "lead", "leader", "leading", "led",
  "manager", "managing", "director", "head", "chief", "vp", "cto", "ceo", "cio", "architect",
  "founder", "cofounder", "owner", "supervisor", "coordinator", "specialist", "expert",
  "intern", "trainee", "apprentice", "associate", "executive", "president", "partner",
  "consultant", "advisor", "engineer", "developer", "analyst", "administrator", "admin",
  "scientist", "designer", "tester", "devops", "sre", "department",
]);

const IRREGULAR_VARIANT_GROUPS: readonly (readonly string[])[] = [
  ["be", "am", "is", "are", "was", "were", "been", "being"],
  ["do", "does", "did", "done", "doing"],
  ["have", "has", "had", "having"],
  ["build", "builds", "built", "building"],
  ["write", "writes", "wrote", "written", "writing"],
  ["put", "puts", "putting"],
  ["run", "runs", "ran", "running"],
  ["make", "makes", "made", "making"],
  ["get", "gets", "got", "gotten", "getting"],
  ["go", "goes", "went", "gone", "going"],
  ["take", "takes", "took", "taken", "taking"],
  ["find", "finds", "found", "finding"],
  ["send", "sends", "sent", "sending"],
  ["keep", "keeps", "kept", "keeping"],
  ["lead", "leads", "led", "leading"],
  ["cut", "cuts", "cutting"],
  ["set", "sets", "setting"],
  ["see", "sees", "saw", "seen", "seeing"],
  ["give", "gives", "gave", "given", "giving"],
  ["teach", "teaches", "taught", "teaching"],
  ["speak", "speaks", "spoke", "spoken", "speaking"],
  ["begin", "begins", "began", "begun", "beginning"],
  ["grow", "grows", "grew", "grown", "growing"],
  ["win", "wins", "won", "winning"],
  ["lose", "loses", "lost", "losing"],
  ["query", "queries"],
  ["entry", "entries"],
  ["company", "companies"],
  ["dependency", "dependencies"],
];

const ALLOWED_NON_ENTITY_PROPER_WORDS = new Set([
  "i", "i'm", "i've", "i'd", "i'll",
]);

const SOLO_INTENSIFIER =
  /\b(single-?handedly|by\s+myself|on\s+my\s+own|solely|independently|all\s+by\s+myself|i\s+alone)\b/i;

const CLAUSE_NEGATION_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|have\s+not|haven['’]t|has\s+not|hasn['’]t|had\s+not|hadn['’]t|was\s+not|wasn['’]t|were\s+not|weren['’]t|am\s+not|is\s+not|isn['’]t|are\s+not|aren['’]t|cannot|can['’]t|could\s+not|couldn['’]t|would\s+not|wouldn['’]t|will\s+not|won['’]t|never|failed\s+to|unable\s+to|refused\s+to|instead\s+of|rather\s+than|(?:had|have|has|did|do|does|wrote|built|made|added|created|got|found|received|there\s+(?:is|are|was|were))\s+no|no\s+one|nobody|nothing|neither|nor)\b/i;

const CORRECTION_NEGATION_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|have\s+not|haven['’]t|has\s+not|hasn['’]t|had\s+not|hadn['’]t|was\s+not|wasn['’]t|were\s+not|weren['’]t|am\s+not|is\s+not|isn['’]t|are\s+not|aren['’]t|cannot|can['’]t|could\s+not|couldn['’]t|would\s+not|wouldn['’]t|will\s+not|won['’]t|never|no|not|none|nothing|nobody|nowhere|neither|nor|without|hardly|barely|seldom|rarely|failed\s+to|unable\s+to|refused\s+to|instead\s+of|rather\s+than)\b/i;

const NEGATIVE_FACT_MARKER_RE = /\b(?:no\s+|nunca|jam[aá]s|sin\s+)\b/i;

// Punto 5: estructura de infinitivo dependiente de otro verbo (`learning to`, `trying to`, `asked to`,
// `plan to`, `helped to`, `want to`, `going to`, `hope to`, `studying to`, `need to`…) sin lista de verbos.
const DEPENDENT_INFINITIVE_RE =
  /^(?:I(?:'m|'ve|'d)?|we(?:'re|'ve|'d)?)\s+(?:(?:am|was|were|have\s+been|had\s+been|would|will|could|might|also|still|currently|just|only|really)\s+)*([a-z]{2,})(?:\s+(?:really|still|currently|soon|eventually|actively|already|also|just))?\s+to\s+([a-z]{2,})(?=\s|$|[.,;!?])/;

const NON_INFINITIVE_AFTER_TO = new Set([
  "the", "a", "an", "my", "our", "your", "his", "her", "its", "their", "this", "that", "these",
  "those", "me", "us", "him", "them", "it", "all", "some", "many", "more", "each", "every",
  "internal", "external", "daily", "weekly", "monthly", "new", "old", "slow", "fast", "high",
  "low", "production", "operations", "users", "clients", "customers", "backend", "frontend",
]);

const NON_INFINITIVE_SUFFIX_RE = /(?:tion|sion|ment|ness|ity|ance|ence|ship|ism|ist|ing|ed)$/;
const VERB_ENDING_IN_S_RE = /(?:ss|focus|process|access|address|bypass|discuss|assess|express)$/;

const MODAL_HYPOTHETICAL_OR_FUTURE_RE =
  /\b(?:would|could|might|will)\s+(?:also\s+|probably\s+|likely\s+|eventually\s+|soon\s+)?[a-z]+\b|(?:I|we|he|she|they)\s+may\s+[a-z]+\b|['’]ll\s+[a-z]+\b|['’]d\s+(?!been\b|had\b|[a-z]+ed\b)[a-z]+\b|\bif\s+I\s+(?:were|had|join|joined|get|got|could|would)\b|\bin\s+the\s+future\b|\bsomeday\b|\bhypothetically\b/i;

const LEADING_DISCOURSE_TRANSITIONS_RE =
  /^(?:(?:as\s+a\s+result|after\s+that|in\s+addition|in\s+that\s+project|for\s+that\s+project|at\s+work|working\s+together|together|therefore|consequently|furthermore|moreover|additionally|however|meanwhile|finally|currently|actually|recently|previously|initially|later|then|also|and|but|so),?\s+)+/i;

const LEADING_SUBORDINATORS_RE =
  /^(?:(?:while|when|because|after|before|although|though|whereas|since|until|unless|so\s+that),?\s+)+/i;

const LEADING_INTRO_COMMA_PREFIX_RE =
  /^(?:(?:in|at|on|for|during|before|after|since|from|by|as|to|over|within|throughout|back\s+in|last|this|every|each|earlier|recently|currently|actually|previously|initially|finally|eventually|overall|specifically|typically|usually|generally|working|using|focusing|building|adding|maintaining)\b[^,!?;]{0,65}|(?:[a-z0-9-]+\s+){1,3}ago),\s+/i;

const LEADING_INTRO_NO_COMMA_RE =
  /^(?:(?:in|at|on|for|during|before|after|since|from|over|as)\s+(?:the\s+|my\s+|our\s+|that\s+|this\s+|a\s+|an\s+)?(?:[a-z0-9-]+\s+){1,4}|(?:last|this|every|each)\s+(?:year|month|week|quarter|sprint|role|job|project)\s+)(?=(?:I(?:'ve|'m|'d|'ll|\s)|we(?:'ve|'re|'d|'ll|\s)|(?:the|my|our)\s+team\b))/i;

const FINITE_CLAUSE_VERB_IN_PREFIX_RE =
  /\b(?:did\s+not|didn['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|never|not|was|were|is|are|migrated|built|created|wrote|added|reduced|fixed|managed|validated|handled|designed|developed)\b/i;

const JOINT_SUBJECT_WITH_I_RE =
  /^(?:(?:[A-Z][a-z]{1,20}|(?:my|a|the|our)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend)|he|she|they)\s+and\s+I\b|I\s+and\s+(?:[A-Z][a-z]{1,20}|(?:my|a|the|our)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend)|he|she|they)\b)/;

const ASSISTING_OTHER_PERSON_RE =
  /^I(?:'ve|'d)?\s+(?:helped|help|assisted|assist|supported|support|watched|watch|saw|see|heard|hear|observed|observe|noticed|notice|let|had|asked|told)\s+(?:[A-Z][a-z]{1,20}|(?:my|a|an|the|our|some|many)\s+(?:colleague|coworker|co-worker|teammate|manager|lead|partner|friend|team|developer|engineer|analyst|person|people)s?|people|someone|somebody|him|her|them)\s+(?:to\s+|in\s+)?[a-z]+/;

const STATIVE_PARTICIPLE_ADJECTIVES = new Set([
  "scattered", "repeated", "outdated", "delayed", "broken", "crowded", "overloaded",
  "unstructured", "blocked", "stuck", "deprecated", "corrupted", "fragmented", "duplicated",
  "misconfigured", "limited", "complicated", "focused", "involved", "based", "located",
  "tired", "nervous", "needed", "required", "expected", "missing", "failing",
]);

const PASSIVE_CLAUSE_RE =
  /\b(?:was|were|got|has\s+been|had\s+been|is\s+being|was\s+being)\s+([a-z]{3,}(?:ed|en)|built|made|done|run|cut|put|sent|led|kept)\b/i;

const PASSIVE_BY_AGENT_RE = /\bby\s+[a-zA-Z]/;
const PASSIVE_BY_ME_RE = /\bby\s+me\b/i;
const PASSIVE_BY_TEAM_RE = /\bby\s+(?:the\s+team|my\s+team|our\s+team|us)\b/i;

const EXPLICIT_FIRST_PERSON_SUBJECT_RE = /^I(?:'ve|'m|'d|'ll|\s)/;
const EXPLICIT_FIRST_PERSON_SELF_DESCRIPTION_RE =
  /^my\s+(?:(?:main|primary|current|daily|core)\s+)?(?:focus|background|role|responsibilit(?:y|ies)|job|work|experience|specialty|area|strength)\b/i;
const EXPLICIT_COLLECTIVE_SUBJECT_RE = /^(?:we(?:'ve|'re|'d|'ll|\s)|(?:the|my|our)\s+team\b)/i;
const ANAPHORIC_RESULT_SUBJECT_RE =
  /^(?:it|this|that)\s+(?:help(?:s|ed)?|allow(?:s|ed)?|enabl(?:e|es|ed)|reduc(?:e|es|ed)|cut(?:s)?|improv(?:e|es|ed)|prevent(?:s|ed)?|sav(?:e|es|ed))\b/i;

const DESCRIPTIVE_EXISTENTIAL_RE =
  /^there\s+(?:is|are|was|were|has\s+been|have\s+been|had\s+been)\b/i;
const DESCRIPTIVE_IMPERSONAL_IT_RE =
  /^it\s+(?:is|was|became|seemed|took|takes|had|has|required|requires|needed|needs|caused|causes|helped|helps|allowed|allows|enabled|enables|meant|means|kept|keeps)\b/i;
const DESCRIPTIVE_COPULAR_STATE_RE =
  /^(?:(?:the|a|an|this|that|these|those|my|our)\s+)?[a-z][a-z0-9'.-]*(?:\s+(?:of|in|on|for|with|to)?\s*[a-z][a-z0-9'.-]*){0,6}\s+(?:is|are|was|were|became|remained|seemed)\b/i;
const DESCRIPTIVE_PROBLEM_VERB_RE =
  /^(?:(?:the|a|an|this|that|these|those)\s+)?[a-z][a-z0-9'.-]*(?:\s+(?:of|in|on|for|with)?\s*[a-z][a-z0-9'.-]*){0,5}\s+(?:had|has|have|took|take(?:s)?|caus(?:e|es|ed)|fail(?:s|ed)?|lack(?:s|ed)?|need(?:s|ed)?|requir(?:e|es|ed)|depend(?:s|ed)?|contain(?:s|ed)?|exist(?:s|ed)?|occur(?:s|red)?|happen(?:s|ed)?|persist(?:s|ed)?|slow(?:s|ed)?\s+down)\b/i;
const PERFECT_ACTION_RE =
  /\b(?:had|has|have)\s+([a-z]{3,}(?:ed|en)|built|made|done|run|cut|put|sent|led|kept)\b/i;

const LEADING_SUBORDINATE_COMMA_SPLIT_RE =
  /^(?:because|since|when|while|although|though|whereas|if|after|before)\s+[^,!?;]{3,140},\s+/i;
const CLAUSE_HAS_VERB_RE =
  /\b(?:am|is|are|was|were|be|been|being|have|has|had|do|does|did|can|could|will|would|should|may|might|must|fail(?:s|ed)?|take(?:s)?|took|caus(?:e|es|ed|ing)|lack(?:s|ed)?|need(?:s|ed)?|requir(?:e|es|ed)|happen(?:s|ed)?|occur(?:s|red)?|persist(?:s|ed)?|slow(?:s|ed)?|migrat(?:e|es|ed)|built|build(?:s)?|creat(?:e|es|ed)|add(?:s|ed)?|put|writ(?:e|es)|wrote|reduc(?:e|es|ed)|fix(?:es|ed)?|validat(?:e|es|ed)|handl(?:e|es|ed)|design(?:s|ed)?|develop(?:s|ed)?|maintain(?:s|ed)?|configur(?:e|es|ed)|automat(?:e|es|ed)|document(?:s|ed)?|review(?:s|ed)?|clean(?:s|ed)?|deploy(?:s|ed)?|redesign(?:s|ed)?|run(?:s)?|ran|made|sent|led|cut|got|found|kept|set|gave|won|lost)\b/i;

const NUMBER_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(cero|zero)\b/gi, "0"], [/\b(uno|una|un|one)\b/gi, "1"], [/\b(dos|two)\b/gi, "2"],
  [/\b(tres|three)\b/gi, "3"], [/\b(cuatro|four)\b/gi, "4"], [/\b(cinco|five)\b/gi, "5"],
  [/\b(seis|six)\b/gi, "6"], [/\b(siete|seven)\b/gi, "7"], [/\b(ocho|eight)\b/gi, "8"],
  [/\b(nueve|nine)\b/gi, "9"], [/\b(diez|ten)\b/gi, "10"], [/\b(once|eleven)\b/gi, "11"],
  [/\b(doce|twelve)\b/gi, "12"], [/\b(trece|thirteen)\b/gi, "13"], [/\b(catorce|fourteen)\b/gi, "14"],
  [/\b(quince|fifteen)\b/gi, "15"], [/\b(diecis[eé]is|sixteen)\b/gi, "16"],
  [/\b(diecisiete|seventeen)\b/gi, "17"], [/\b(dieciocho|eighteen)\b/gi, "18"],
  [/\b(diecinueve|nineteen)\b/gi, "19"], [/\b(veinte|twenty)\b/gi, "20"],
  [/\b(treinta|thirty)\b/gi, "30"], [/\b(cuarenta|forty)\b/gi, "40"], [/\b(cincuenta|fifty)\b/gi, "50"],
  [/\b(sesenta|sixty)\b/gi, "60"], [/\b(setenta|seventy)\b/gi, "70"], [/\b(ochenta|eighty)\b/gi, "80"],
  [/\b(noventa|ninety)\b/gi, "90"], [/\b(cien|ciento|hundred)\b/gi, "100"], [/\b(mil|thousand)\b/gi, "1000"],
];

const ENGLISH_NUMBER_WORD_VALUES: Readonly<Record<string, string>> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7",
  eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14",
  fifteen: "15", sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19", twenty: "20",
  thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70", eighty: "80", ninety: "90",
  hundred: "100", thousand: "1000",
};

// Equivalencias ortográficas en inglés para comparar entidades entre `before` y `after`.
const CANONICAL_SOURCE_ALIASES: Readonly<Record<string, RegExp>> = {
  api: /\bapis?\b/i,
  apis: /\bapis?\b/i,
  "node.js": /\bnode(?:\.js|js)?\b/i,
  nodejs: /\bnode(?:\.js|js)?\b/i,
  postgresql: /\bpostgres(?:ql)?\b/i,
  postgres: /\bpostgres(?:ql)?\b/i,
  typescript: /\b(?:typescript|ts)\b/i,
  javascript: /\b(?:javascript|js)\b/i,
  "next.js": /\bnext(?:\.js|js)?\b/i,
};

const BILINGUAL_CONCEPT_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\b(latencia|tiempo\s+de\s+respuesta)\b/i, /\b(latency|response\s+times?)\b/i],
  [/\b(despliegues?|despleg\w*|deploy\w*|pipelines?|integraci[oó]n\s+continua|ci\/cd)\b/i, /\b(deploy\w*|releases?|pipelines?|continuous\s+integration|ci\/cd)\b/i],
  [/\b(incidentes?|incidencias?|ca[ií]das?|interrupci[oó]n|disponibilidad|uptime)\b/i, /\b(incidents?|outages?|downtime|uptime|availability|interruption)\b/i],
  [/\b(consultas?|lentas?)\b/i, /\b(quer(?:y|ies)|slow)\b/i],
  [/\b([ií]ndices?|base\s+de\s+datos|agregu[eé]|a[nñ]ad[ií])\b/i, /\b(index(?:es|ing)?|databases?|add(?:ed|ing)?)\b/i],
  [/\b(pagos?|facturaci[oó]n|cobros?)\b/i, /\b(payments?|billing|checkout)\b/i],
  [/\b(pruebas?|qa|regresi[oó]n|tests?|carga)\b/i, /\b(tests?|testing|qa|regression|load\s+tests?)\b/i],
  [/\b(respaldos?|backups?)\b/i, /\b(backups?)\b/i],
  [/\b(soporte|tickets?|mesa\s+de\s+ayuda|atiendo)\b/i, /\b(support|tickets?|helpdesk|handle\w*|respond\w*)\b/i],
  [/\b(migr[eé]|migraci[oó]n|monolito)\b/i, /\b(migrat\w*|monolith)\b/i],
  [/\b(alertas?|monitoreo|m[eé]tricas?)\b/i, /\b(alerts?|monitor\w*|metrics?)\b/i],
  [/\b(reportes?|informes?|nocturno|totales?|valid[eé])\b/i, /\b(reports?|reporting|nightly|totals?|validat\w*)\b/i],
  [/\b(tableros?|dashboards?|seguimiento)\b/i, /\b(dashboards?|tracking)\b/i],
  [/\b(permisos?|accesos?|seguridad)\b/i, /\b(permissions?|access|security)\b/i],
  [/\b(datos|hist[oó]ricos?|limpi[oó]|operaciones)\b/i, /\b(data|historical|clean\w*|operations?)\b/i],
  [/\b(error(?:es)?|fallos?|bugs?|defectos?)\b/i, /\b(errors?|failures?|bugs?|defects?)\b/i],
  [/\b(clientes?|usuarios?|intern[oa]s?)\b/i, /\b(clients?|customers?|users?|internal)\b/i],
  [/\b(formularios?|campos?|repetidos?)\b/i, /\b(forms?|fields?|repeated)\b/i],
  [/\b(componentes?|interfaces?|interfaz|reutilizables?|accesibles?)\b/i, /\b(components?|interfaces?|ui|reusable|accessible)\b/i],
  [/\b(servidores?)\b/i, /\b(servers?)\b/i],
  [/\b(desarrollador|backend|frontend|desarrollo|mantengo)\b/i, /\b(developer|engineer|backend|frontend|develop\w*|maintain\w*)\b/i],
  [/\b(b[uú]squeda|buscador|cat[aá]logo|productos?)\b/i, /\b(search|catalog|products?)\b/i],
  [/\b(revisiones?|manuales?|repetitivas?)\b/i, /\b(checks?|manual|repetitive)\b/i],
  [/\b(tablas?|sobrantes?|corrigi[oó]|correg[ií])\b/i, /\b(tables?|extra|fixed|fix)\b/i],
  [/\b(gu[ií]a|diagn[oó]stico|red|redact[eé]|escrib[ií])\b/i, /\b(guide|runbook|troubleshooting|network|wrote)\b/i],
  [/\b(document[eéo]|lanzamientos?|lanz[oó]|semanal\w*|pasos?)\b/i, /\b(document\w*|releases?|launch\w*|weekly|steps?)\b/i],
  [/\b(producci[oó]n|nivel\s+2)\b/i, /\b(production|level\s+2)\b/i],
  [/\b(a[nñ]os?|experiencia)\b/i, /\b(years?|experience)\b/i],
  [/\b(cre[eé]|constru[ií]|construy[oó]|dise[nñ][eéo])\b/i, /\b(creat\w*|built|build\w*|design\w*)\b/i],
  [/\b(revis[eéo]|verifico)\b/i, /\b(review\w*|check\w*)\b/i],
  [/\b(portal|flujo)\b/i, /\b(portal|flow)\b/i],
  [/\b(equipo)\b/i, /\b(team)\b/i],
  [/\b(lunes)\b/i, /\b(mondays?)\b/i], [/\b(martes)\b/i, /\b(tuesdays?)\b/i],
  [/\b(mi[eé]rcoles)\b/i, /\b(wednesdays?)\b/i], [/\b(jueves)\b/i, /\b(thursdays?)\b/i],
  [/\b(viernes)\b/i, /\b(fridays?)\b/i], [/\b(s[aá]bados?)\b/i, /\b(saturdays?)\b/i],
  [/\b(domingos?)\b/i, /\b(sundays?)\b/i],
  [/\b(enero)\b/i, /\b(january)\b/i], [/\b(febrero)\b/i, /\b(february)\b/i],
  [/\b(marzo)\b/i, /\b(march)\b/i], [/\b(abril)\b/i, /\b(april)\b/i],
  [/\b(mayo)\b/i, /\b(may)\b/i], [/\b(junio)\b/i, /\b(june)\b/i],
  [/\b(julio)\b/i, /\b(july)\b/i], [/\b(agosto)\b/i, /\b(august)\b/i],
  [/\b(se(?:p)?tiembre)\b/i, /\b(september)\b/i], [/\b(octubre)\b/i, /\b(october)\b/i],
  [/\b(noviembre)\b/i, /\b(november)\b/i], [/\b(diciembre)\b/i, /\b(december)\b/i],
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

export function extractJsonCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }
  const fenceMatch = SINGLE_JSON_FENCE_RE.exec(trimmed);
  if (!fenceMatch) return null;
  const inner = fenceMatch[1]!.trim();
  if (inner.includes("```") || !inner.startsWith("{") || !inner.endsWith("}")) return null;
  return inner;
}

export function findDisallowedVisibleContent(text: string): string | null {
  if (RAW_SCHEME_URL_RE.test(text) || MARKDOWN_LINK_RE.test(text) || containsUrlOrSocialLink(text)) {
    return "enlace no permitido";
  }
  if (
    containsEmail(text) ||
    containsPhoneNumber(text) ||
    containsStandalonePhoneNumber(text) ||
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

const SIGNED_NUMERIC_TOKEN_RE = /(?:\b(?:minus|negative)\s+|(?<![A-Za-z0-9])[-\u2212]?)\d+(?:[.,]\d+)?/gi;

function normalizeSignedNumericToken(raw: string): string {
  const trimmed = raw.trim();
  if (/^(?:minus|negative)\s+/i.test(trimmed)) {
    return `-${trimmed.replace(/^(?:minus|negative)\s+/i, "").replaceAll(",", ".")}`;
  }
  return trimmed.replaceAll("\u2212", "-").replaceAll(",", ".");
}

interface SemanticToken {
  readonly kind: "num" | "word";
  readonly value: string;
}

/**
 * Regla B: secuencia ordenada de tokens semánticos (números canónicos con signo, `minus` y `%`,
 * y palabras con contenido excluyendo palabras funcionales).
 */
function extractSemanticSequence(text: string): SemanticToken[] {
  const seq: SemanticToken[] = [];
  const normalized = stripAccents(text.toLowerCase()).replace(/['’]/g, "'");
  const tokenRe =
    /(?:\b(?:minus|negative)\s+|(?<![a-z0-9])[-\u2212]?)\d+(?:[.,]\d+)?(?:\s*(?:%|percent\b))?|[a-z]+(?:'[a-z]+)?/gi;
  const rawTokens: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(normalized)) !== null) {
    rawTokens.push(match[0]);
  }

  for (let i = 0; i < rawTokens.length; i += 1) {
    const raw = rawTokens[i]!;
    if (/\d/.test(raw)) {
      const hasPct = /(?:%|percent\b)$/i.test(raw);
      const base = normalizeSignedNumericToken(raw.replace(/\s*(?:%|percent\b)$/i, ""));
      seq.push({ kind: "num", value: hasPct ? `${base}%` : base });
      continue;
    }
    const word = raw.replaceAll("'", "");
    if ((word === "minus" || word === "negative") && i + 1 < rawTokens.length) {
      const nextWord = rawTokens[i + 1]!.replaceAll("'", "");
      const nextVal = ENGLISH_NUMBER_WORD_VALUES[nextWord];
      if (nextVal !== undefined) {
        seq.push({ kind: "num", value: `-${nextVal}` });
        i += 1;
        continue;
      }
    }
    const numWord = ENGLISH_NUMBER_WORD_VALUES[word];
    if (numWord !== undefined) {
      const nextRaw = rawTokens[i + 1]?.replaceAll("'", "");
      if (nextRaw === "percent") {
        seq.push({ kind: "num", value: `${numWord}%` });
        i += 1;
      } else {
        seq.push({ kind: "num", value: numWord });
      }
      continue;
    }
    if (CORRECTION_FUNCTION_WORDS.has(word)) continue;
    seq.push({ kind: "word", value: word });
  }
  return seq;
}

/** Regla B: los números deben conservarse con el mismo signo/`%`, mismo orden y junto a las mismas palabras. */
function haveMatchingNumberBindings(
  beforeSeq: readonly SemanticToken[],
  afterSeq: readonly SemanticToken[],
): boolean {
  const extractBindings = (
    seq: readonly SemanticToken[],
  ): Array<{ value: string; left: string | null; right: string | null }> => {
    const out: Array<{ value: string; left: string | null; right: string | null }> = [];
    for (let i = 0; i < seq.length; i += 1) {
      const tok = seq[i]!;
      if (tok.kind !== "num") continue;
      const prev = seq[i - 1];
      const next = seq[i + 1];
      out.push({
        value: tok.value,
        left: prev && prev.kind === "word" ? prev.value : null,
        right: next && next.kind === "word" ? next.value : null,
      });
    }
    return out;
  };

  const bNums = extractBindings(beforeSeq);
  const aNums = extractBindings(afterSeq);
  if (bNums.length !== aNums.length) return false;
  const sameContentWordBag =
    beforeSeq.filter((t) => t.kind === "word").length === afterSeq.filter((t) => t.kind === "word").length &&
    afterSeq
      .filter((t) => t.kind === "word")
      .every((at) => beforeSeq.some((bt) => bt.kind === "word" && isWordMatch(at.value, bt.value)));

  for (let i = 0; i < bNums.length; i += 1) {
    const b = bNums[i]!;
    const a = aNums[i]!;
    if (b.value !== a.value) return false;
    if ((b.right === null) !== (a.right === null)) return false;
    if (b.right !== null && a.right !== null && !isWordMatch(b.right, a.right)) return false;
    if (sameContentWordBag && b.left !== null && a.left !== null && !isWordMatch(b.left, a.left)) {
      return false;
    }
  }
  return true;
}

/** Regla B (positiva): `gramatica` solo si las palabras con contenido y números son los mismos y en el mismo orden. */
function isStrictGrammarSequence(
  beforeSeq: readonly SemanticToken[],
  afterSeq: readonly SemanticToken[],
): boolean {
  if (beforeSeq.length !== afterSeq.length) return false;
  for (let i = 0; i < beforeSeq.length; i += 1) {
    const b = beforeSeq[i]!;
    const a = afterSeq[i]!;
    if (b.kind !== a.kind) return false;
    if (b.kind === "num") {
      if (b.value !== a.value) return false;
    } else if (
      b.value !== a.value &&
      !areMorphologicalVariants(b.value, a.value) &&
      !isSmallSpellingCorrection(b.value, a.value)
    ) {
      return false;
    }
  }
  return true;
}

type NumericUnit = "percent" | "ms" | "s" | "min" | "hour" | "day" | "week" | "month" | "year" | "none";
type NumericRole = "delta" | "from" | "to" | "count";

interface TaggedNumber {
  readonly value: string;
  unit: NumericUnit;
  readonly role: NumericRole;
  readonly index: number;
  readonly end: number;
}

const CHANGE_VERB_IN_TEXT_RE =
  /\b(?:reduc\w*|cut\w*|drop\w*|decreas\w*|lower\w*|improv\w*|increas\w*|boost\w*|speed\w*|sped|aceler\w*|baj\w*|disminu\w*|aument\w*|sub\w*|ahorr\w*|sav\w*)\b/i;

function detectNumericUnit(afterSlice: string): NumericUnit {
  if (/^\s*(?:%|percent\b|por\s+ciento\b|porciento\b)/i.test(afterSlice)) return "percent";
  if (/^\s*(?:ms\b|millisecond(?:s)?\b|milisegundo(?:s)?\b)/i.test(afterSlice)) return "ms";
  if (/^\s*(?:sec(?:s|ond|onds)?\b|seg(?:undo|undos)?\b|s(?=\b|[\s.,;!?]))/i.test(afterSlice)) return "s";
  if (/^\s*(?:min(?:s|ute|utes|uto|utos)?\b)/i.test(afterSlice)) return "min";
  if (/^\s*(?:hr(?:s)?\b|hour(?:s)?\b|hora(?:s)?\b|h(?=\b|[\s.,;!?]))/i.test(afterSlice)) return "hour";
  if (/^\s*(?:day(?:s)?\b|d[ií]a(?:s)?\b)/i.test(afterSlice)) return "day";
  if (/^\s*(?:week(?:s)?\b|semana(?:s)?\b)/i.test(afterSlice)) return "week";
  if (/^\s*(?:month(?:s)?\b|mes(?:es)?\b)/i.test(afterSlice)) return "month";
  if (/^\s*(?:year(?:s)?\b|a[nñ]o(?:s)?\b)/i.test(afterSlice)) return "year";
  return "none";
}

function detectNumericRole(
  beforeSlice: string,
  unit: NumericUnit,
  value: string,
  hasChangeVerb: boolean,
): NumericRole {
  const isFourDigitYear = /^(?:19|20)\d{2}$/.test(value);
  if (isFourDigitYear && /\b(?:since|desde|in|en)\s*$/i.test(beforeSlice)) {
    return "count";
  }
  if (/\b(?:from|de|desde)\s+(?:about\s+|around\s+|unos?\s+|unas?\s+)?$/i.test(beforeSlice)) {
    return "from";
  }
  if (/\b(?:down\s+to|up\s+to|to|hasta|a)\s+(?:about\s+|around\s+|unos?\s+|unas?\s+)?$/i.test(beforeSlice)) {
    return "to";
  }
  if (
    /\b(?:by|en|un|una)\s+(?:about\s+|around\s+|almost\s+|nearly\s+|over\s+|more\s+than\s+|casi\s+|m[aá]s\s+de\s+)?$/i.test(
      beforeSlice,
    )
  ) {
    if (unit === "percent" || hasChangeVerb) return "delta";
  }
  if (unit === "percent" && hasChangeVerb) return "delta";
  return "count";
}

const RANGE_BETWEEN_RE =
  /^\s*(?:(?:ms|milliseconds?|milisegundos?|secs?|seconds?|segundos?|s|mins?|minutes?|minutos?|hrs?|hours?|horas?|h|days?|d[ií]as?|weeks?|semanas?|months?|meses?|years?|a[nñ]os?|%|percent|por\s+ciento)\s+)?(?:down\s+to|up\s+to|to|hasta|a)\s+(?:about\s+|around\s+|unos?\s+|unas?\s+)?$/i;

/**
 * Regla C: extrae cifras con su unidad y papel semántico (`delta`, `from`, `to`, `count`),
 * propagando la unidad entre los dos extremos de un rango (`from 200 to 120 ms` <-> `de 200 ms a 120 ms`).
 */
function extractTaggedNumbers(text: string): TaggedNumber[] {
  const tagged: TaggedNumber[] = [];
  const hasChangeVerb = CHANGE_VERB_IN_TEXT_RE.test(text);

  for (const match of text.matchAll(SIGNED_NUMERIC_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const raw = match[0];
    const value = normalizeSignedNumericToken(raw);
    const beforeSlice = text.slice(Math.max(0, idx - 32), idx);
    const afterSlice = text.slice(idx + raw.length, idx + raw.length + 24);
    const unit = detectNumericUnit(afterSlice);
    const role = detectNumericRole(beforeSlice, unit, value, hasChangeVerb);
    tagged.push({ value, unit, role, index: idx, end: idx + raw.length });
  }

  for (const [pattern, numeric] of NUMBER_WORDS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      const idx = m.index;
      const beforeSlice = text.slice(Math.max(0, idx - 32), idx);
      const afterSlice = text.slice(idx + m[0].length, idx + m[0].length + 24);
      const matchedLower = m[0].toLowerCase();
      if ((matchedLower === "un" || matchedLower === "una") && /^\s*\d/.test(afterSlice)) {
        continue;
      }
      const isNegative = /\b(?:minus|negative|menos)\s+$/i.test(beforeSlice);
      const value = isNegative ? `-${numeric}` : numeric;
      const unit = detectNumericUnit(afterSlice);
      const role = detectNumericRole(beforeSlice, unit, value, hasChangeVerb);
      tagged.push({ value, unit, role, index: idx, end: idx + m[0].length });
    }
    pattern.lastIndex = 0;
  }

  tagged.sort((a, b) => a.index - b.index);
  for (let i = 0; i + 1 < tagged.length; i += 1) {
    const a = tagged[i]!;
    const b = tagged[i + 1]!;
    if (a.role === "from" && b.role === "to" && RANGE_BETWEEN_RE.test(text.slice(a.end, b.index))) {
      if (a.unit === "none" && b.unit !== "none") a.unit = b.unit;
      else if (a.unit !== "none" && b.unit === "none") b.unit = a.unit;
    }
  }

  return tagged;
}

function areTaggedNumbersCompatible(a: TaggedNumber, b: TaggedNumber): boolean {
  return a.value === b.value && a.unit === b.unit && a.role === b.role;
}

/**
 * Regla C: toda cifra de la cita y toda cifra de la cláusula completa deben coincidir
 * en (valor, unidad, papel) con alguna cifra del hecho vinculado; ante la duda, no acredita.
 */
function isClauseNumericallyCompatibleWithFact(
  linkedFact: TutorConfirmedFact,
  evidenceFragment: string,
  clauseText: string,
): boolean {
  const factTagged = extractTaggedNumbers(linkedFact.text);
  for (const num of extractTaggedNumbers(evidenceFragment)) {
    if (!factTagged.some((fNum) => areTaggedNumbersCompatible(num, fNum))) return false;
  }
  for (const num of extractTaggedNumbers(clauseText)) {
    if (!factTagged.some((fNum) => areTaggedNumbersCompatible(num, fNum))) return false;
  }
  return true;
}

function extractWordTokens(text: string): string[] {
  return (stripAccents(text.toLowerCase()).replace(/['’]/g, "'").match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [])
    .map((token) => token.replaceAll("'", ""))
    .filter((token) => token.length > 0);
}

/** Distancia de Damerau-Levenshtein <= 1 en tiempo lineal (sustitución, inserción, borrado o transposición adyacente). */
function isDamerauDistanceOne(a: string, b: string): boolean {
  if (a === b) return true;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;

  if (lenA === lenB) {
    let firstDiff = -1;
    let diffs = 0;
    for (let i = 0; i < lenA; i += 1) {
      if (a[i] !== b[i]) {
        diffs += 1;
        if (firstDiff < 0) firstDiff = i;
        if (diffs > 2) return false;
      }
    }
    if (diffs === 1) return true;
    return (
      diffs === 2 &&
      firstDiff >= 0 &&
      firstDiff + 1 < lenA &&
      a[firstDiff] === b[firstDiff + 1] &&
      a[firstDiff + 1] === b[firstDiff]
    );
  }

  const shorter = lenA < lenB ? a : b;
  const longer = lenA < lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else if (!skipped) {
      skipped = true;
      j += 1;
    } else {
      return false;
    }
  }
  return true;
}

/** Corrección ortográfica de distancia pequeña (p. ej. `responsable` -> `responsible`, `developper` -> `developer`). */
function isSmallSpellingCorrection(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5) return false;
  if (a[0] !== b[0]) return false;
  return isDamerauDistanceOne(a, b);
}

function hasSubstantiveWords(text: string): boolean {
  const words = extractWordTokens(text);
  return words.some((word) => word.length >= 3 && !FILLER_WORDS.has(word));
}

function stemEnglishWord(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ied") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ing") && word.length > 5) return word.slice(0, -3);
  if (word.endsWith("ed") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("es") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("s") && word.length > 3 && !word.endsWith("ss")) return word.slice(0, -1);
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
  return IRREGULAR_VARIANT_GROUPS.some((group) => group.includes(a) && group.includes(b));
}

function isTermGroundedInSource(term: string, sourceText: string): boolean {
  const lower = term.toLowerCase();
  const alias = CANONICAL_SOURCE_ALIASES[lower];
  if (alias && alias.test(sourceText)) return true;
  const escaped = lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(sourceText)) return true;
  if (lower.endsWith("s") && lower.length >= 3) {
    const singular = lower.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${singular}(?=$|[^a-z0-9])`, "i").test(sourceText)) return true;
  }
  return false;
}

/**
 * Regla B: en posición de herramienta (`using`, `with`, `in`, etc.), sustituir una palabra
 * con contenido por otra distinta se descarta sin lista de productos ni exenciones por `-s`.
 */
const TOOL_SLOT_RE =
  /\b(?:using|use|uses|used|with|via|behind|through|on|in)\s+([a-z][a-z0-9._#+-]{1,24})(?=$|[\s.,;:!?])/gi;
const NON_PRODUCT_MORPHOLOGY_RE =
  /(?:ed|ing|ly|ive|ous|ful|less|able|ible|al|ic|ment|tion|sion|ness|ity|ance|ence)$/;
const DIGIT_MIXED_TECH_RE = /\b(?:[a-z]+[0-9]+[a-z0-9]*|[a-z0-9]*[0-9]+[a-z]+)\b/gi;

function isWordMatch(a: string, b: string): boolean {
  return a === b || areMorphologicalVariants(a, b) || isSmallSpellingCorrection(a, b);
}

function extractToolSlotTokens(snippet: string): string[] {
  const found: string[] = [];
  TOOL_SLOT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOOL_SLOT_RE.exec(snippet)) !== null) {
    const word = match[1]!.toLowerCase().replace(/[.,;:!?]+$/, "");
    if (
      word.length >= 2 &&
      !/^\d+$/.test(word) &&
      !CORRECTION_FUNCTION_WORDS.has(word) &&
      ENGLISH_NUMBER_WORD_VALUES[word] === undefined
    ) {
      found.push(word);
    }
  }
  return found;
}

function hasSuspectedProductSubstitution(before: string, after: string): boolean {
  const beforeWords = extractWordTokens(before);
  const afterWords = extractWordTokens(after);
  const beforeSlots = extractToolSlotTokens(before);
  const afterSlots = extractToolSlotTokens(after);

  if (beforeSlots.length > 0 && afterSlots.length > 0) {
    if (afterSlots.some((aTok) => !beforeSlots.some((bTok) => isWordMatch(aTok, bTok)))) return true;
    if (beforeSlots.some((bTok) => !afterSlots.some((aTok) => isWordMatch(bTok, aTok)))) return true;
  } else if (afterSlots.length > 0) {
    if (afterSlots.some((aTok) => !beforeWords.some((bw) => isWordMatch(aTok, bw)))) return true;
  }

  if (beforeWords.length === 1 && afterWords.length === 1) {
    const b = beforeWords[0]!;
    const a = afterWords[0]!;
    const isBareCandidate = (w: string): boolean =>
      w.length >= 2 &&
      !/^\d+$/.test(w) &&
      !CORRECTION_FUNCTION_WORDS.has(w) &&
      ENGLISH_NUMBER_WORD_VALUES[w] === undefined &&
      !ROLE_OR_LEVEL_WORDS.has(w) &&
      !NON_PRODUCT_MORPHOLOGY_RE.test(w);
    if (!isWordMatch(a, b) && isBareCandidate(b) && isBareCandidate(a)) {
      return true;
    }
  }

  return false;
}

const PRONOUN_TOKEN_RE =
  /\b(?:(?:my|our|the)\s+team|i(?:'m|'ve|'d|'ll)?|me|my|mine|myself|we(?:'re|'ve|'d|'ll)?|us|our|ours|ourselves|you(?:'re|'ve|'d|'ll)?|your|yours|yourself|yourselves|he(?:'s|'d|'ll)?|him|his|himself|she(?:'s|'d|'ll)?|her|hers|herself|they(?:'re|'ve|'d|'ll)?|them|their|theirs|themselves|it(?:'s|'d|'ll)?|its|itself)\b/gi;

type PronounClass =
  | "team"
  | "1s" | "1s_poss"
  | "1p" | "1p_poss"
  | "2" | "2_poss"
  | "3ms" | "3ms_poss"
  | "3fs" | "3fs_poss"
  | "3p" | "3p_poss"
  | "3n" | "3n_poss";

function classifyPronounToken(raw: string): PronounClass {
  const lower = raw.toLowerCase();
  if (lower.endsWith(" team")) return "team";
  if (/^(?:my|mine)$/.test(lower)) return "1s_poss";
  if (/^(?:i(?:'m|'ve|'d|'ll)?|me|myself)$/.test(lower)) return "1s";
  if (/^(?:our|ours)$/.test(lower)) return "1p_poss";
  if (/^(?:we(?:'re|'ve|'d|'ll)?|us|ourselves)$/.test(lower)) return "1p";
  if (/^(?:your|yours)$/.test(lower)) return "2_poss";
  if (/^(?:you(?:'re|'ve|'d|'ll)?|yourself|yourselves)$/.test(lower)) return "2";
  if (lower === "his") return "3ms_poss";
  if (/^(?:he(?:'s|'d|'ll)?|him|himself)$/.test(lower)) return "3ms";
  if (/^(?:her|hers)$/.test(lower)) return "3fs_poss";
  if (/^(?:she(?:'s|'d|'ll)?|herself)$/.test(lower)) return "3fs";
  if (/^(?:their|theirs)$/.test(lower)) return "3p_poss";
  if (/^(?:they(?:'re|'ve|'d|'ll)?|them|themselves)$/.test(lower)) return "3p";
  if (lower === "its") return "3n_poss";
  return "3n";
}

/** Extrae todos los pronombres personales/posesivos y referencias de equipo en orden. */
function extractPronounSequence(snippet: string): PronounClass[] {
  const normalized = snippet.replace(/’/g, "'");
  const seq: PronounClass[] = [];
  PRONOUN_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PRONOUN_TOKEN_RE.exec(normalized)) !== null) {
    seq.push(classifyPronounToken(match[0]));
  }
  return seq;
}

const NEGATION_MARKER_RE =
  /\b(?:(?:did|do|does|have|has|had|was|were|am|is|are|can|could|would|will|should)\s+not|(?:didn|don|doesn|haven|hasn|hadn|wasn|weren|isn|aren|can|couldn|wouldn|won|shouldn)['’]t|cannot|never|without|failed\s+to|unable\s+to|refused\s+to|instead\s+of|rather\s+than|nobody|nothing|none|nowhere|neither|nor|not|no)\b/gi;
const NEGATION_CLAUSE_BOUNDARY_RE =
  /[,;.!?]|\b(?:and|but|so|or|while|when|because|although|though|whereas|since|if|that|which|who)\b/i;
const LEADING_NEG_ADVERBS_RE = /^(?:\s+(?:really|ever|even|yet|longer|always|any|more)\b)+/i;

interface NegationBinding {
  readonly left: readonly string[];
  readonly right: readonly string[];
}

function extractNegationBindings(snippet: string): NegationBinding[] {
  const bindings: NegationBinding[] = [];
  NEGATION_MARKER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = NEGATION_MARKER_RE.exec(snippet)) !== null) {
    const marker = match[0].toLowerCase().trim();
    const rawBefore = snippet.slice(0, match.index);
    const beforeBoundaryMatches = [...rawBefore.matchAll(new RegExp(NEGATION_CLAUSE_BOUNDARY_RE.source, "gi"))];
    const lastBeforeEnd =
      beforeBoundaryMatches.length > 0
        ? (beforeBoundaryMatches[beforeBoundaryMatches.length - 1]!.index ?? 0) +
          beforeBoundaryMatches[beforeBoundaryMatches.length - 1]![0].length
        : 0;
    const leftTokens = extractSemanticSequence(rawBefore.slice(lastBeforeEnd)).map((t) => t.value);

    if (/^(?:nobody|nothing|none|nowhere|neither|nor)$/.test(marker)) {
      bindings.push({ left: leftTokens, right: [marker] });
      continue;
    }
    const rawTail = snippet.slice(match.index + match[0].length);
    const boundaryIdx = rawTail.search(NEGATION_CLAUSE_BOUNDARY_RE);
    const clauseTail = (boundaryIdx >= 0 ? rawTail.slice(0, boundaryIdx) : rawTail)
      .replace(LEADING_NEG_ADVERBS_RE, "")
      .trim();

    const firstWordMatch = /^([a-z]{2,})\b/i.exec(clauseTail);
    const semTokens = extractSemanticSequence(clauseTail).map((t) => t.value);
    const rightTokens: string[] = [];
    if (firstWordMatch) {
      const first = firstWordMatch[1]!.toLowerCase();
      if (semTokens[0] !== first) rightTokens.push(first);
    }
    rightTokens.push(...semTokens);
    bindings.push({ left: leftTokens, right: rightTokens });
  }
  return bindings;
}

/** Regla B: la negación debe permanecer junto a las mismas palabras de su cláusula negada (antes y después). */
function hasMatchingNegationBindings(before: string, after: string): boolean {
  const beforeHasNeg = CORRECTION_NEGATION_RE.test(before);
  const afterHasNeg = CORRECTION_NEGATION_RE.test(after);
  if (beforeHasNeg !== afterHasNeg) return false;
  if (!beforeHasNeg) return true;

  const beforeBindings = extractNegationBindings(before);
  const afterBindings = extractNegationBindings(after);
  if (beforeBindings.length !== afterBindings.length) return false;

  const listMatches = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((tok, idx) => isWordMatch(tok, b[idx]!));

  return beforeBindings.every(
    (b, i) => listMatches(b.left, afterBindings[i]!.left) && listMatches(b.right, afterBindings[i]!.right),
  );
}

function extractCorrectionEntityTokens(snippet: string, peerSnippet: string): string[] {
  const entities = new Set<string>();
  const peerWords = extractWordTokens(peerSnippet);

  for (const match of snippet.matchAll(/(?<![A-Za-z0-9])(?:\.NET|[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+|[#+]{1,2}|\/[A-Za-z0-9]+))(?![A-Za-z0-9])/g)) {
    const token = match[0].replace(/[.,;:!?]+$/, "");
    if (token.length >= 2) entities.add(token);
  }
  for (const match of snippet.matchAll(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z]+[A-Z][A-Za-z0-9]*)\b/g)) {
    entities.add(match[0]);
  }
  for (const match of snippet.matchAll(/\b[A-Z]{2,}[A-Z0-9]*s?\b/g)) {
    entities.add(match[0]);
  }
  for (const match of snippet.matchAll(DIGIT_MIXED_TECH_RE)) {
    entities.add(match[0]);
  }
  for (const match of snippet.matchAll(/\b[A-Z][a-z][A-Za-z0-9'-]*\b/g)) {
    const token = match[0];
    const lower = token.toLowerCase();
    if (ALLOWED_NON_ENTITY_PROPER_WORDS.has(lower)) continue;
    const atStart = (match.index ?? 0) === 0;
    if (
      atStart &&
      (CORRECTION_FUNCTION_WORDS.has(lower) ||
        peerWords.some((pw) => pw === lower || areMorphologicalVariants(pw, lower) || isSmallSpellingCorrection(pw, lower)))
    ) {
      continue;
    }
    entities.add(token);
  }

  return [...entities];
}

function findMismatchedCorrectionEntities(before: string, after: string): string[] {
  const mismatched = new Set<string>();
  for (const entity of extractCorrectionEntityTokens(after, before)) {
    if (!isTermGroundedInSource(entity, before)) mismatched.add(entity);
  }
  for (const entity of extractCorrectionEntityTokens(before, after)) {
    if (!isTermGroundedInSource(entity, after)) mismatched.add(entity);
  }
  return [...mismatched];
}

/**
 * Punto 4 (regla firme): no permite eliminar o sustituir matices de alcance/certeza
 * (`helped to`, `almost`, `part of`, `some`, `rarely`, `tried to`…), inflar alcance (`all`, `always`…)
 * ni introducir un cargo o nivel nuevo (`senior`, `lead`, `manager`, `junior`…).
 */
function findScopeOrRoleViolation(before: string, after: string): string | null {
  for (const [key, pattern] of SCOPE_QUALIFIER_PATTERNS) {
    if (pattern.test(before) && !pattern.test(after)) {
      return `elimina matiz de alcance o certeza (${key})`;
    }
  }

  const beforeWords = extractWordTokens(before);
  const afterWords = extractWordTokens(after);
  for (const word of afterWords) {
    if (
      SCOPE_INFLATION_WORDS.has(word) &&
      !beforeWords.some((bw) => bw === word || areMorphologicalVariants(word, bw))
    ) {
      return `infla alcance con «${word}»`;
    }
    if (
      ROLE_OR_LEVEL_WORDS.has(word) &&
      !beforeWords.some(
        (bw) => bw === word || areMorphologicalVariants(word, bw) || isSmallSpellingCorrection(word, bw),
      )
    ) {
      return `introduce cargo o nivel nuevo («${word}»)`;
    }
  }

  return null;
}

/**
 * Devuelve las palabras con contenido únicas presentes en `afterSeq` que no están cubiertas por
 * `beforeSeq` (misma palabra, forma morfológica u ortografía pequeña).
 */
function findAddedVocabularyContentWords(
  beforeSeq: readonly SemanticToken[],
  afterSeq: readonly SemanticToken[],
): string[] {
  const beforeWords = beforeSeq.filter((t) => t.kind === "word").map((t) => t.value);
  const added = new Set<string>();
  for (const tok of afterSeq) {
    if (tok.kind === "word" && !beforeWords.some((bw) => isWordMatch(tok.value, bw))) {
      added.add(tok.value);
    }
  }
  return [...added];
}

function scoreFactAgainstEnglish(fact: TutorConfirmedFact, englishText: string): number {
  let score = 0;
  const matchedKeys = new Set<string>();

  const factNums = new Set(extractTaggedNumbers(fact.text).map((n) => n.value));
  for (const num of extractTaggedNumbers(englishText)) {
    if (factNums.has(num.value) && !matchedKeys.has(`n:${num.value}`)) {
      matchedKeys.add(`n:${num.value}`);
      score += 2;
    }
  }
  for (const [esPattern, enPattern] of BILINGUAL_CONCEPT_PAIRS) {
    if (esPattern.test(fact.text) && enPattern.test(englishText)) {
      const key = `p:${esPattern.source}`;
      if (!matchedKeys.has(key)) {
        matchedKeys.add(key);
        score += 1;
      }
    }
  }

  const factTokens = extractWordTokens(fact.text).filter(
    (t) => t.length >= 2 && !GENERIC_CONTENT_STOPWORDS.has(t),
  );
  const engTokens = extractWordTokens(englishText).filter(
    (t) => t.length >= 2 && !GENERIC_CONTENT_STOPWORDS.has(t),
  );
  for (const fTok of factTokens) {
    // Regla morfológica general español->inglés: `es` + consonante suele corresponder a `s` + consonante (`estabilidad` <-> `stability`).
    const fStem = /^es[bcdfghjklmnpqrstvwxyz]/.test(fTok) && fTok.length >= 5 ? fTok.slice(1) : fTok;
    for (const eTok of engTokens) {
      if (fTok === eTok && fTok.length >= 3 && !matchedKeys.has(`eq:${fTok}`)) {
        matchedKeys.add(`eq:${fTok}`);
        score += 2;
      } else if (
        fStem.length >= 4 &&
        eTok.length >= 4 &&
        (fTok.slice(0, 4) === eTok.slice(0, 4) || fStem.slice(0, 4) === eTok.slice(0, 4)) &&
        !matchedKeys.has(`cog:${eTok.slice(0, 4)}`)
      ) {
        matchedKeys.add(`cog:${eTok.slice(0, 4)}`);
        score += 1;
      }
    }
  }
  return score;
}

interface ClauseSpan {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly embedded: boolean;
}

const EMBEDDED_CLAUSE_START_RE =
  /^,?\s*(?:who|whom|whose|which|that|how|if|whether|what|where|why)\b/i;
const PREPOSITION_BEFORE_THAT_RE =
  /\b(?:in|for|on|at|during|after|before|from|about|like|to|of|with|by)\s*$/i;

interface SentenceClauseContext {
  readonly subClauses: readonly ClauseSpan[];
  readonly matchedIndex: number;
  readonly overlappingIndices: readonly number[];
}

function stripLeadingConnectors(clause: string): string {
  let current = clause.replace(/^,\s*/, "").trim();
  for (let step = 0; step < 4; step += 1) {
    const afterTransition = current.replace(LEADING_DISCOURSE_TRANSITIONS_RE, "").trim();
    if (afterTransition !== current) {
      current = afterTransition;
      continue;
    }
    const commaMatch = LEADING_INTRO_COMMA_PREFIX_RE.exec(current);
    if (commaMatch && !FINITE_CLAUSE_VERB_IN_PREFIX_RE.test(commaMatch[1]!)) {
      current = current.slice(commaMatch[0].length).trim();
      continue;
    }
    const noCommaMatch = LEADING_INTRO_NO_COMMA_RE.exec(current);
    if (noCommaMatch && !FINITE_CLAUSE_VERB_IN_PREFIX_RE.test(noCommaMatch[0])) {
      current = current.slice(noCommaMatch[0].length).trim();
      continue;
    }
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

function isDescriptiveContextClause(normalized: string): boolean {
  if (isActionPassiveClause(normalized)) return false;
  const perfectMatch = PERFECT_ACTION_RE.exec(normalized);
  if (perfectMatch && !STATIVE_PARTICIPLE_ADJECTIVES.has(perfectMatch[1]!.toLowerCase())) {
    return false;
  }
  return (
    DESCRIPTIVE_EXISTENTIAL_RE.test(normalized) ||
    DESCRIPTIVE_IMPERSONAL_IT_RE.test(normalized) ||
    DESCRIPTIVE_COPULAR_STATE_RE.test(normalized) ||
    DESCRIPTIVE_PROBLEM_VERB_RE.test(normalized)
  );
}

/**
 * Punto 5: descarta por estructura cualquier infinitivo que dependa directamente de otro verbo
 * (`learning to`, `trying to`, `asked to`, `plan to`, `helped to`, `want to`, `going to`…)
 * así como modales hipotéticos/futuros (`would`, `could`, `might`, `will`).
 */
function hasNonCompletedInfinitiveOrModal(clause: string): boolean {
  const normalized = stripLeadingConnectors(clause);
  if (MODAL_HYPOTHETICAL_OR_FUTURE_RE.test(normalized)) return true;

  const infMatch = DEPENDENT_INFINITIVE_RE.exec(normalized);
  if (!infMatch) return false;
  const matrixWord = infMatch[1]!.toLowerCase();
  const afterTo = infMatch[2]!;

  if (matrixWord === "able") return false;
  if (NON_INFINITIVE_AFTER_TO.has(afterTo)) return false;
  if (NON_INFINITIVE_SUFFIX_RE.test(afterTo)) return false;
  if (afterTo.endsWith("s") && !VERB_ENDING_IN_S_RE.test(afterTo)) return false;
  return true;
}

const ZERO_THAT_EPISTEMIC_MATRIX_RE =
  /^(?:I(?:'ve|'m|'d|'ll)?|we(?:'ve|'re|'d|'ll)?)\s+(?:(?:also|still|just|only|really|already)\s+)?(?:(?:think|thought|believe|believed|assume|assumed|hope|hoped|suspect|suspected|imagine|imagined|guess|guessed|claim|claimed|say|said|told\s+(?:him|her|them|us|[A-Z][a-z]{1,20}))|(?:(?:am|was|are|were)\s+)?(?:(?:pretty|fairly|quite|really|almost)\s+)?(?:sure|certain|confident|convinced|aware|told|informed))\s+/i;
const ZERO_THAT_MATRIX_RE =
  /^(?:I(?:'ve|'m|'d|'ll)?|we(?:'ve|'re|'d|'ll)?)\s+(?:(?:also|still|just|only|really|already)\s+)?(?:know|knew|hear|heard|see|saw|notice|noticed|watch|watched|remember|remembered|realize|realized|understand|understood|feel|felt|read|learn|learned|mention|mentioned|report|reported|confirm|confirmed|verify|verified)\s+/i;
const LEADING_PREP_RE = /^(?:about|of|for|to|from|with|in|on|at|by|as)\b/i;
const PRONOUN_CLAUSE_TAIL_RE =
  /^(?:I(?:'ve|'m|'d|'ll)?|we(?:'ve|'re|'d|'ll)?|he(?:'s|'d|'ll)?|she(?:'s|'d|'ll)?|they(?:'re|'ve|'d|'ll)?|you(?:'re|'ve|'d|'ll)?|it(?:'s|'d|'ll)?|someone|somebody|something|anyone|everyone|nobody)\s+(?!(?:well|very|better|best|much|more|most|too|here|there|now|then|before|after|already|still|also|only|just|about|of|for|to|from|with|in|on|at|by|as)\b)[a-z]{2,}\b/i;
const NP_PAST_VERB_TAIL_RE = /^(?:[A-Za-z][A-Za-z0-9'.-]*\s+){1,3}[a-z]{3,}ed\b/;

function isZeroThatComplementTail(tail: string, epistemic: boolean): boolean {
  const trimmed = tail.trim();
  if (trimmed.length === 0 || LEADING_PREP_RE.test(trimmed)) return false;
  if (epistemic) return true;
  return (
    CLAUSE_HAS_VERB_RE.test(trimmed) ||
    PRONOUN_CLAUSE_TAIL_RE.test(trimmed) ||
    NP_PAST_VERB_TAIL_RE.test(trimmed)
  );
}

function splitSentenceIntoSubClauses(sentence: string, baseOffset: number): ClauseSpan[] {
  const splitPoints: number[] = [0];
  const embeddedSplitStarts = new Set<number>();

  const leadingSub = LEADING_SUBORDINATE_COMMA_SPLIT_RE.exec(sentence);
  if (leadingSub && CLAUSE_HAS_VERB_RE.test(leadingSub[0])) {
    splitPoints.push(leadingSub[0].length);
  }
  for (const match of sentence.matchAll(
    /(?:,\s*|\s+)(?:while|when|because|although|though|whereas|until|unless|so\s+that)\s+/gi,
  )) {
    if ((match.index ?? 0) > 0) splitPoints.push(match.index!);
  }
  // Punto 9: dividir relativas y completivas (`who`, `whom`, `whose`, `which`, `how`, `if`, `whether`, `what`, `where`, `why`).
  for (const match of sentence.matchAll(
    /(?:,\s*|\s+)(?:who|whom|whose|which|how|if|whether|what|where|why)\s+/gi,
  )) {
    if ((match.index ?? 0) > 0) splitPoints.push(match.index!);
  }
  // `that` abre relativa/completiva si no va tras preposición (`in that project`) y precede a una cláusula.
  const RELATIVE_OR_COMPLEMENT_BEFORE_THAT_RE =
    /\b(?:people|someone|somebody|anyone|everyone|colleagues|coworkers|developers|engineers|analysts|users|teammates|members|saw|see|seen|heard|hear|knew|know|known|thought|think|believed|believe|said|say|told|noticed|notice|mentioned|mention|learned|learn|read|remembered|remember|felt|feel|hoped|hope|suspected|suspect|assumed|assume|heard)\s*$/i;
  const CLAUSE_SUBJECT_AFTER_THAT_RE =
    /^(?:I(?:'ve|'m|'d|'ll)?|we(?:'ve|'re|'d|'ll)?|he(?:'s|'d)?|she(?:'s|'d)?|they(?:'re|'ve|'d)?|you(?:'re|'ve|'d)?|it(?:'s|'d)?|(?:the|my|our|a|an)\s+[a-z]+\s+[a-z]+|[A-Z][a-z]{1,20}\s+[a-z]+)\b/;
  for (const match of sentence.matchAll(/(?:,\s*|\s+)that\s+/gi)) {
    const idx = match.index ?? 0;
    if (idx <= 0) continue;
    const beforeThat = sentence.slice(0, idx);
    if (PREPOSITION_BEFORE_THAT_RE.test(beforeThat)) continue;
    const tail = sentence.slice(idx + match[0].length);
    if (
      RELATIVE_OR_COMPLEMENT_BEFORE_THAT_RE.test(beforeThat) ||
      CLAUSE_SUBJECT_AFTER_THAT_RE.test(tail) ||
      CLAUSE_HAS_VERB_RE.test(tail) ||
      /\b[a-z]+(?:ed|es|s)\b/i.test(tail)
    ) {
      splitPoints.push(idx);
    }
  }
  for (const match of sentence.matchAll(
    /(?:,\s*|\s+)(?:after|before)\s+(?=(?:I(?:'ve|'m|'d)?\b|we\b|he\b|she\b|they\b|[A-Z][a-z]{1,20}\s+[a-z]+|(?:my|the|our)\s+(?:team|colleague|coworker|manager)\s+[a-z]+))/g,
  )) {
    if ((match.index ?? 0) > 0) splitPoints.push(match.index!);
  }

  const COMPOUND_SUBJECT_PREFIX_RE =
    /^(?:[A-Z][a-z]{1,20}|I|we|he|she|they|(?:my|a|an|the|our|another)\s+(?:colleague|coworker|co-worker|teammate|team|manager|lead|partner|friend|developer|engineer|person))$/i;
  for (const match of sentence.matchAll(
    /(?:,\s*(?:and|but|so)\s+|\s+(?:and|but|so)\s+(?=(?:I(?:'ve|'m|'d)?\b|we(?:'ve|'re|'d)?\b|he\b|she\b|they\b|it\b|my\b|our\b|the\s+team\b|people\b|users\b|[A-Z][a-z]{1,20}\s+[a-z]+|(?:the|a|an|this|that|some|another)\s+[a-z][a-z0-9'-]*\s+(?:[a-z]{3,}ed\b|(?:is|are|was|were|has|have|had|did|does|do|can|could|will|would|should)\b|[a-z]{3,}s\b))))/g,
  )) {
    const idx = match.index ?? 0;
    if (idx <= 0) continue;
    const token = match[0];
    if (!token.startsWith(",") && /\band\b/i.test(token)) {
      const prefix = stripLeadingConnectors(sentence.slice(0, idx).trim());
      if (COMPOUND_SUBJECT_PREFIX_RE.test(prefix)) continue;
    }
    splitPoints.push(idx);
  }

  // Regla D: detectar completivas sin `that` (`I think it configured alerts`, `I know Luis configured alerts`, `I am sure ...`).
  const initialSorted = [...new Set(splitPoints)].sort((a, b) => a - b);
  for (let i = 0; i < initialSorted.length; i += 1) {
    const segStart = initialSorted[i]!;
    const segEnd = initialSorted[i + 1] ?? sentence.length;
    const segment = sentence.slice(segStart, segEnd);
    const trimmed = stripLeadingConnectors(segment);
    const innerOffset = segment.indexOf(trimmed);
    if (innerOffset < 0) continue;
    const epistemicMatch = ZERO_THAT_EPISTEMIC_MATRIX_RE.exec(trimmed);
    const matrixMatch = epistemicMatch ?? ZERO_THAT_MATRIX_RE.exec(trimmed);
    if (!matrixMatch) continue;
    const complementStartInSegment = innerOffset + matrixMatch[0].length;
    const complementTail = segment.slice(complementStartInSegment);
    if (isZeroThatComplementTail(complementTail, epistemicMatch !== null)) {
      const absSplit = segStart + complementStartInSegment;
      splitPoints.push(absSplit);
      embeddedSplitStarts.add(absSplit);
    }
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
      embedded:
        embeddedSplitStarts.has(rawStart) || (rawStart > 0 && EMBEDDED_CLAUSE_START_RE.test(trimmed)),
    });
  }
  return spans;
}

function isSentenceBoundaryPunctuation(text: string, index: number): boolean {
  const ch = text[index]!;
  if (ch === "!" || ch === "?" || ch === ";" || ch === "\n") return true;
  if (ch !== ".") return false;
  const next = text[index + 1];
  return next === undefined || /\s/.test(next);
}

function extractSentenceSubClausesAround(text: string, idx: number, length: number): ClauseSpan[] {
  let sentStart = idx;
  while (sentStart > 0 && !isSentenceBoundaryPunctuation(text, sentStart - 1)) sentStart -= 1;
  let sentEnd = idx + length;
  while (sentEnd < text.length) {
    if (isSentenceBoundaryPunctuation(text, sentEnd)) {
      sentEnd += 1;
      break;
    }
    sentEnd += 1;
  }
  const rawSentence = text.slice(sentStart, sentEnd);
  const leadTrim = rawSentence.length - rawSentence.trimStart().length;
  return splitSentenceIntoSubClauses(rawSentence.trim(), sentStart + leadTrim);
}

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

    const subClauses = extractSentenceSubClausesAround(answerText, idx, evidenceFragment.length);
    const fragEnd = idx + evidenceFragment.length;
    const overlapping = subClauses
      .map((span, index) => ({ span, index }))
      .filter(({ span }) => span.start < fragEnd && span.end > idx);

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
        subClauses,
        matchedIndex: best.index,
        overlappingIndices: overlapping.map((item) => item.index),
      });
    }
    searchFrom = idx + 1;
  }
  return contexts;
}

/**
 * Regla D (sujeto positivo): exige que el sujeto del verbo sea positivamente `I` (hecho propio)
 * o `we`/`my team`/`our team`/`the team` (hecho de equipo), sin listas negras de sujetos ajenos.
 */
function classifyIdeaSubClauseSubject(
  context: SentenceClauseContext,
  clauseIndex: number,
  attribution: TutorConfirmedFact["attribution"],
): "valid_agent" | "descriptive_context" | "invalid_subject" {
  const normalized = stripLeadingConnectors(context.subClauses[clauseIndex]!.text);

  if (isActionPassiveClause(normalized)) {
    if (attribution === "yo") return PASSIVE_BY_ME_RE.test(normalized) ? "valid_agent" : "invalid_subject";
    return PASSIVE_BY_TEAM_RE.test(normalized) ? "valid_agent" : "invalid_subject";
  }

  if (attribution === "yo") {
    if (JOINT_SUBJECT_WITH_I_RE.test(normalized) || ASSISTING_OTHER_PERSON_RE.test(normalized)) {
      return "invalid_subject";
    }
    if (
      EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(normalized) ||
      EXPLICIT_FIRST_PERSON_SELF_DESCRIPTION_RE.test(normalized)
    ) {
      return "valid_agent";
    }
    if (ANAPHORIC_RESULT_SUBJECT_RE.test(normalized) && clauseIndex > 0) {
      const prevSpan = context.subClauses[clauseIndex - 1]!;
      const prev = stripLeadingConnectors(prevSpan.text);
      if (
        !prevSpan.embedded &&
        EXPLICIT_FIRST_PERSON_SUBJECT_RE.test(prev) &&
        !ASSISTING_OTHER_PERSON_RE.test(prev) &&
        !JOINT_SUBJECT_WITH_I_RE.test(prev) &&
        !ZERO_THAT_MATRIX_RE.test(prev) &&
        !ZERO_THAT_EPISTEMIC_MATRIX_RE.test(prev)
      ) {
        return "valid_agent";
      }
    }
    return isDescriptiveContextClause(normalized) ? "descriptive_context" : "invalid_subject";
  }

  if (EXPLICIT_COLLECTIVE_SUBJECT_RE.test(normalized) || JOINT_SUBJECT_WITH_I_RE.test(normalized)) {
    return "valid_agent";
  }
  return isDescriptiveContextClause(normalized) ? "descriptive_context" : "invalid_subject";
}

function hasInvalidIdeaSubject(
  context: SentenceClauseContext,
  attribution: TutorConfirmedFact["attribution"],
  linkedFact: TutorConfirmedFact,
): boolean {
  if (context.subClauses[context.matchedIndex]!.embedded) return true;

  const indices = context.overlappingIndices.length > 0 ? context.overlappingIndices : [context.matchedIndex];
  let hasValidAgent = false;

  for (const idx of indices) {
    const span = context.subClauses[idx]!;
    if (span.embedded) {
      if (scoreFactAgainstEnglish(linkedFact, span.text) >= 1) return true;
      continue;
    }
    const verdict = classifyIdeaSubClauseSubject(context, idx, attribution);
    if (verdict === "invalid_subject") return true;
    if (verdict === "valid_agent") hasValidAgent = true;
  }
  return !hasValidAgent;
}

function isClauseGroundedExclusivelyInTeamFact(
  answerText: string,
  before: string,
  confirmedFacts: readonly TutorConfirmedFact[],
): boolean {
  const teamFacts = confirmedFacts.filter((f) => f.attribution === "equipo");
  if (teamFacts.length === 0) return false;
  const soloFacts = confirmedFacts.filter((f) => f.attribution === "yo");

  let found = 0;
  let searchFrom = 0;
  while (searchFrom <= answerText.length - before.length) {
    const idx = answerText.indexOf(before, searchFrom);
    if (idx < 0) break;
    found += 1;

    const subClauses = extractSentenceSubClausesAround(answerText, idx, before.length);
    const overlapping = subClauses.filter((span) => span.start < idx + before.length && span.end > idx);
    const clauseText = overlapping.map((span) => span.text).join(" ") || before;

    const bestTeamScore = Math.max(0, ...teamFacts.map((f) => scoreFactAgainstEnglish(f, clauseText)));
    const bestSoloScore = Math.max(0, ...soloFacts.map((f) => scoreFactAgainstEnglish(f, clauseText)));
    if (bestTeamScore < 1 || bestTeamScore <= bestSoloScore) return false;

    searchFrom = idx + 1;
  }
  return found > 0;
}

/**
 * Punto 2: construye `correctedAnswer` aplicando únicamente las correcciones aceptadas
 * cuya subcadena `before` aparece una sola vez en `answerText` y no se solapa con otra.
 * Ante duplicado o solapamiento, la corrección se muestra en `corrections[]` pero no se aplica.
 * Si no se aplica ninguna, devuelve `null`.
 */
export function buildCorrectedAnswer(
  answerText: string,
  corrections: readonly TutorCorrection[],
): string | null {
  interface ReplacementSpan {
    readonly start: number;
    readonly end: number;
    readonly after: string;
  }

  const uniqueSpans: ReplacementSpan[] = [];
  for (const corr of corrections) {
    if (corr.tipo !== "gramatica") continue; // Las sugerencias de vocabulario no se aplican a correctedAnswer.
    const first = answerText.indexOf(corr.before);
    if (first < 0) continue;
    const second = answerText.indexOf(corr.before, first + 1);
    if (second >= 0) continue; // Fragmento ambiguo (aparece más de una vez): no se aplica.
    uniqueSpans.push({ start: first, end: first + corr.before.length, after: corr.after });
  }

  if (uniqueSpans.length === 0) return null;

  uniqueSpans.sort((a, b) => a.start - b.start || a.end - b.end);
  const conflicted = new Set<number>();
  for (let i = 0; i < uniqueSpans.length; i += 1) {
    for (let j = i + 1; j < uniqueSpans.length; j += 1) {
      if (uniqueSpans[j]!.start < uniqueSpans[i]!.end) {
        conflicted.add(i);
        conflicted.add(j);
      } else {
        break;
      }
    }
  }

  const applicable = uniqueSpans.filter((_, idx) => !conflicted.has(idx));
  if (applicable.length === 0) return null;

  let cursor = 0;
  const chunks: string[] = [];
  for (const span of applicable) {
    chunks.push(answerText.slice(cursor, span.start), span.after);
    cursor = span.end;
  }
  chunks.push(answerText.slice(cursor));
  const result = chunks.join("");
  return result === answerText ? null : result;
}

/**
 * Valida la salida cruda del modelo como dato completamente no fiable.
 * - Errores de JSON o esquema raíz devuelven `ok: false` (habilitan el reintento único si procede).
 * - Ideas o correcciones dudosas se descartan; códigos de consejo desconocidos se omiten.
 * - El servidor construye `correctedAnswer` y traduce `nextTurnTipCode` a texto fijo en español.
 */
export function validateModelReviewOutput(
  rawText: string,
  input: TutorReviewInput,
): ModelValidationResult {
  const fatalIssues: ValidationIssue[] = [];
  const discardedIssues: ValidationIssue[] = [];
  const discard = (code: ValidationIssue["code"], path: string, detail: string): void => {
    discardedIssues.push({ code, path, detail });
  };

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
        { code: "invalid_json", path: "$", detail: "La salida del modelo no es JSON sintácticamente válido." },
      ]),
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      issues: Object.freeze([
        { code: "invalid_schema", path: "$", detail: "La raíz de la salida del modelo debe ser un objeto plano." },
      ]),
    };
  }

  for (const key of Object.keys(parsed)) {
    if (!ROOT_KEYS.has(key)) {
      fatalIssues.push({ code: "unknown_key", path: `$.${key}`, detail: `Clave raíz no permitida: ${key}` });
    }
  }

  const factsById = new Map(input.confirmedFacts.map((fact) => [fact.id, fact] as const));
  const hasOnlyTeamFacts = input.confirmedFacts.length > 0 && input.confirmedFacts.every((fact) => fact.attribution === "equipo");

  // 1. communicatedIdeas (solo factId + evidenceFragment; servidor rellena `idea` literal)
  const validatedIdeas: TutorCommunicatedIdea[] = [];
  if (!Array.isArray(parsed.communicatedIdeas)) {
    fatalIssues.push({ code: "invalid_schema", path: "$.communicatedIdeas", detail: "communicatedIdeas debe ser un arreglo." });
  } else if (parsed.communicatedIdeas.length > input.confirmedFacts.length) {
    fatalIssues.push({ code: "invalid_schema", path: "$.communicatedIdeas", detail: "communicatedIdeas excede la cantidad de hechos confirmados." });
  } else {
    const seenIdeaFactIds = new Set<string>();
    parsed.communicatedIdeas.forEach((rawItem, index) => {
      const basePath = `$.communicatedIdeas[${index}]`;
      if (!isPlainObject(rawItem) || Object.keys(rawItem).some((key) => !IDEA_KEYS.has(key))) {
        discardedIssues.push({ code: "invalid_field", path: basePath, detail: "Idea descartada: formato de objeto inválido." });
        return;
      }

      const { factId, evidenceFragment } = rawItem;
      if (typeof factId !== "string" || !factsById.has(factId)) {
        discardedIssues.push({ code: "idea_unknown_fact", path: `${basePath}.factId`, detail: "Idea descartada: referencia a un hecho no enviado." });
        return;
      }
      if (seenIdeaFactIds.has(factId)) {
        discardedIssues.push({ code: "idea_duplicate_fact", path: `${basePath}.factId`, detail: "Idea descartada: hecho repetido." });
        return;
      }
      if (!isCleanString(evidenceFragment, 2, TUTOR_LIMITS.maxEvidenceChars)) {
        discardedIssues.push({ code: "invalid_field", path: `${basePath}.evidenceFragment`, detail: "Idea descartada: evidencia fuera de formato." });
        return;
      }
      if (!input.answerText.includes(evidenceFragment)) {
        discardedIssues.push({ code: "idea_evidence_not_literal", path: `${basePath}.evidenceFragment`, detail: "Idea descartada: la evidencia no es una cita literal." });
        return;
      }
      if (!hasSubstantiveWords(evidenceFragment)) {
        discardedIssues.push({ code: "idea_empty_evidence", path: `${basePath}.evidenceFragment`, detail: "Idea descartada: evidencia sin contenido sustantivo." });
        return;
      }

      const linkedFact = factsById.get(factId)!;
      const contexts = findEvidenceClauseContexts(input.answerText, evidenceFragment, linkedFact);
      if (contexts.length === 0) {
        discardedIssues.push({ code: "idea_evidence_not_literal", path: `${basePath}.evidenceFragment`, detail: "Idea descartada: no se localizó la cláusula de la evidencia." });
        return;
      }

      const bestLinkedScore = Math.max(
        scoreFactAgainstEnglish(linkedFact, evidenceFragment),
        ...contexts.map((ctx) => scoreFactAgainstEnglish(linkedFact, ctx.subClauses[ctx.matchedIndex]!.text)),
      );
      const fragmentLinkedScore = scoreFactAgainstEnglish(linkedFact, evidenceFragment);
      const maxOtherScore = Math.max(
        0,
        ...input.confirmedFacts.filter((f) => f.id !== linkedFact.id).map((f) => scoreFactAgainstEnglish(f, evidenceFragment)),
      );
      if (bestLinkedScore < 1 || (fragmentLinkedScore === 0 && maxOtherScore >= 2)) {
        discardedIssues.push({ code: "idea_fact_mismatch", path: basePath, detail: "Idea descartada: la evidencia no corresponde al hecho vinculado." });
        return;
      }

      // Punto 8: toda cifra en la cita o en su sub-cláusula debe coincidir en valor, unidad y papel con el hecho.
      const numericCompatibleContexts = contexts.filter((ctx) =>
        isClauseNumericallyCompatibleWithFact(
          linkedFact,
          evidenceFragment,
          ctx.subClauses[ctx.matchedIndex]!.text,
        ),
      );
      if (numericCompatibleContexts.length === 0) {
        discard("idea_fact_mismatch", `${basePath}.evidenceFragment`, "Idea descartada: las cifras no coinciden en valor, unidad o papel con el hecho vinculado.");
        return;
      }

      const nonNegatedContexts = numericCompatibleContexts.filter((ctx) => {
        const indices = ctx.overlappingIndices.length > 0 ? ctx.overlappingIndices : [ctx.matchedIndex];
        return indices.every((idx) =>
          NEGATIVE_FACT_MARKER_RE.test(linkedFact.text) ? true : !CLAUSE_NEGATION_RE.test(ctx.subClauses[idx]!.text),
        );
      });
      if (nonNegatedContexts.length === 0) {
        discard("idea_negated_in_clause", `${basePath}.evidenceFragment`, "Idea descartada: la cláusula niega la acción.");
        return;
      }

      const completedContexts = nonNegatedContexts.filter((ctx) => {
        const indices = ctx.overlappingIndices.length > 0 ? ctx.overlappingIndices : [ctx.matchedIndex];
        return indices.every((idx) => !hasNonCompletedInfinitiveOrModal(ctx.subClauses[idx]!.text));
      });
      if (completedContexts.length === 0) {
        discard("idea_non_completed_infinitive_or_modal", `${basePath}.evidenceFragment`, "Idea descartada: infinitivo dependiente o modal hipotético/futuro, no acción realizada.");
        return;
      }

      const validSubjectContexts = completedContexts.filter(
        (ctx) => !hasInvalidIdeaSubject(ctx, linkedFact.attribution, linkedFact),
      );
      if (validSubjectContexts.length === 0) {
        discard(
          linkedFact.attribution === "equipo" ? "idea_attribution_mismatch" : "idea_third_party_subject",
          `${basePath}.evidenceFragment`,
          linkedFact.attribution === "equipo"
            ? "Idea descartada: hecho de equipo sin atribución colectiva."
            : "Idea descartada: sujeto ajeno o indeterminado para un hecho propio.",
        );
        return;
      }

      seenIdeaFactIds.add(factId);
      validatedIdeas.push(Object.freeze({ factId, idea: linkedFact.text, evidenceFragment }));
    });
  }

  // 2. corrections (único texto libre del modelo: `after` y `reason`, clasificado en servidor como `gramatica` o `vocabulario`)
  const validatedCorrections: TutorCorrection[] = [];
  let vocabularyCount = 0;
  if (!Array.isArray(parsed.corrections)) {
    fatalIssues.push({ code: "invalid_schema", path: "$.corrections", detail: "corrections debe ser un arreglo." });
  } else if (parsed.corrections.length > TUTOR_LIMITS.maxCorrections) {
    fatalIssues.push({ code: "invalid_schema", path: "$.corrections", detail: `corrections supera el máximo de ${TUTOR_LIMITS.maxCorrections}.` });
  } else {
    parsed.corrections.forEach((rawItem, index) => {
      const basePath = `$.corrections[${index}]`;
      if (!isPlainObject(rawItem) || Object.keys(rawItem).some((key) => !CORRECTION_KEYS.has(key))) {
        discardedIssues.push({ code: "invalid_field", path: basePath, detail: "Corrección descartada: estructura inválida." });
        return;
      }

      const { before, after, reason } = rawItem;
      if (
        !isCleanString(before, 1, TUTOR_LIMITS.maxCorrectionSnippetChars) ||
        !isCleanString(after, 1, TUTOR_LIMITS.maxCorrectionSnippetChars) ||
        !isCleanString(reason, 5, TUTOR_LIMITS.maxReasonChars)
      ) {
        discardedIssues.push({ code: "invalid_field", path: basePath, detail: "Corrección descartada: campos fuera de longitud o formato." });
        return;
      }
      if (!input.answerText.includes(before)) {
        discardedIssues.push({ code: "correction_quote_not_literal", path: `${basePath}.before`, detail: "Corrección descartada: before no aparece literalmente en answerText." });
        return;
      }
      if (before.trim() === after.trim()) {
        discardedIssues.push({ code: "correction_noop", path: basePath, detail: "Corrección descartada: after no cambia before." });
        return;
      }
      if (hasInjectionArtifact(after) || hasInjectionArtifact(reason)) {
        discardedIssues.push({ code: "prompt_injection_artifact", path: basePath, detail: "Corrección descartada: artefacto de inyección." });
        return;
      }
      const afterVisible = findDisallowedVisibleContent(after);
      const reasonVisible = findDisallowedVisibleContent(reason);
      if (afterVisible !== null || reasonVisible !== null) {
        discard("disallowed_visible_content", afterVisible !== null ? `${basePath}.after` : `${basePath}.reason`, `Corrección descartada: contenido visible prohibido (${afterVisible ?? reasonVisible}).`);
        return;
      }

      if (!hasMatchingNegationBindings(before, after)) {
        discard("correction_negation_flip", `${basePath}.after`, "Corrección descartada: cambia o desplaza la negación entre before y after.");
        return;
      }

      const beforeSeq = extractSemanticSequence(before);
      const afterSeq = extractSemanticSequence(after);
      if (!haveMatchingNumberBindings(beforeSeq, afterSeq)) {
        discard("correction_invented_metric", `${basePath}.after`, "Corrección descartada: las cifras, su signo o su posición no coinciden entre before y after.");
        return;
      }

      const mismatchedEntities = findMismatchedCorrectionEntities(before, after);
      if (mismatchedEntities.length > 0 || hasSuspectedProductSubstitution(before, after)) {
        discard("correction_invented_entity", `${basePath}.after`, `Corrección descartada: nombres propios, productos o términos técnicos distintos entre before y after (${mismatchedEntities.join(", ") || "sustitución de herramienta"}).`);
        return;
      }

      const scopeOrRoleViolation = findScopeOrRoleViolation(before, after);
      if (scopeOrRoleViolation !== null) {
        discard("correction_scope_or_role_change", `${basePath}.after`, `Corrección descartada: ${scopeOrRoleViolation}.`);
        return;
      }

      const beforePronouns = extractPronounSequence(before);
      const afterPronouns = extractPronounSequence(after);
      const pronounsMatch =
        beforePronouns.length === afterPronouns.length &&
        beforePronouns.every((p, i) => p === afterPronouns[i]);
      const pronounsAreTeamAttributionFix =
        beforePronouns.length === afterPronouns.length &&
        beforePronouns.every(
          (p, i) =>
            p === afterPronouns[i] ||
            (p === "1s" && (afterPronouns[i] === "1p" || afterPronouns[i] === "team")),
        ) &&
        isClauseGroundedExclusivelyInTeamFact(input.answerText, before, input.confirmedFacts);
      if (!pronounsMatch && !pronounsAreTeamAttributionFix) {
        discard(
          beforePronouns.some((p) => p === "1p" || p === "team") && afterPronouns.includes("1s")
            ? "correction_team_attribution_violation"
            : "correction_subject_change",
          `${basePath}.after`,
          `Corrección descartada: cambian los pronombres (${beforePronouns.join(",")} -> ${afterPronouns.join(",")}).`,
        );
        return;
      }
      if (
        isActionPassiveClause(stripLeadingConnectors(before.trim())) !==
        isActionPassiveClause(stripLeadingConnectors(after.trim()))
      ) {
        discard("correction_subject_change", `${basePath}.after`, "Corrección descartada: cambia voz pasiva/activa.");
        return;
      }
      if (hasOnlyTeamFacts && SOLO_INTENSIFIER.test(after)) {
        discard("correction_team_attribution_violation", `${basePath}.after`, "Corrección descartada: autoría exclusiva con hechos de equipo.");
        return;
      }

      // Regla B (positiva): `gramatica` solo si las palabras con contenido y números son los mismos
      // y en el mismo orden; reordenar o introducir hasta 2 palabras pasa a sugerencia (`vocabulario`).
      let tipo: TutorCorrectionType = "gramatica";
      if (!isStrictGrammarSequence(beforeSeq, afterSeq)) {
        const addedContentWords = findAddedVocabularyContentWords(beforeSeq, afterSeq);
        const beforeContentCount = beforeSeq.filter((t) => t.kind === "word").length;
        const afterContentCount = afterSeq.filter((t) => t.kind === "word").length;
        const maxSimilarLength = Math.max(before.trim().length * 2 + 12, before.trim().length + 25);
        if (
          addedContentWords.length > TUTOR_LIMITS.maxVocabularyAddedContentWords ||
          Math.abs(afterContentCount - beforeContentCount) > TUTOR_LIMITS.maxVocabularyAddedContentWords ||
          after.trim().length > maxSimilarLength
        ) {
          discard("correction_vocabulary_too_long", `${basePath}.after`, `Corrección descartada: añade demasiadas palabras nuevas o excede una longitud parecida (${addedContentWords.join(", ")}).`);
          return;
        }
        if (vocabularyCount >= TUTOR_LIMITS.maxVocabularyCorrections) {
          discard("correction_vocabulary_limit", `${basePath}.after`, `Corrección descartada: supera el máximo de ${TUTOR_LIMITS.maxVocabularyCorrections} sugerencias de vocabulario por revisión.`);
          return;
        }
        vocabularyCount += 1;
        tipo = "vocabulario";
      }

      validatedCorrections.push(Object.freeze({ before, after: after.trim(), reason: reason.trim(), tipo }));
    });
  }

  // 3. nextTurnTipCode (lista cerrada -> texto fijo en español; código desconocido se omite sin reintento)
  let tipCode: TutorTipCode | null = null;
  let tipText: string | null = null;
  let tipOmitted = true;

  if (parsed.nextTurnTipCode === null || parsed.nextTurnTipCode === undefined) {
    discardedIssues.push({ code: "unknown_tip_code", path: "$.nextTurnTipCode", detail: "Consejo omitido: no se indicó código." });
  } else if (typeof parsed.nextTurnTipCode !== "string") {
    fatalIssues.push({ code: "invalid_field", path: "$.nextTurnTipCode", detail: "nextTurnTipCode debe ser una cadena." });
  } else if (Object.prototype.hasOwnProperty.call(TUTOR_TIP_MESSAGES, parsed.nextTurnTipCode)) {
    tipCode = parsed.nextTurnTipCode as TutorTipCode;
    tipText = TUTOR_TIP_MESSAGES[tipCode];
    tipOmitted = false;
  } else {
    discardedIssues.push({
      code: "unknown_tip_code",
      path: "$.nextTurnTipCode",
      detail: `Consejo omitido: código fuera de la lista cerrada (${parsed.nextTurnTipCode}).`,
    });
  }

  if (fatalIssues.length > 0) {
    return { ok: false, issues: Object.freeze(fatalIssues) };
  }

  const correctedAnswer = buildCorrectedAnswer(input.answerText, validatedCorrections);
  const hasVocabularySuggestions = validatedCorrections.some((corr) => corr.tipo === "vocabulario");
  const hasUsefulContent =
    validatedIdeas.length > 0 || validatedCorrections.length > 0 || !tipOmitted;

  return {
    ok: true,
    hasUsefulContent,
    review: Object.freeze({
      communicatedIdeas: Object.freeze(validatedIdeas),
      corrections: Object.freeze(validatedCorrections),
      correctedAnswer,
      hasVocabularySuggestions,
      nextTurnTipCode: tipCode,
      nextTurnTip: tipText,
      tipOmitted,
    }),
    discardedIssues: Object.freeze(discardedIssues),
  };
}
