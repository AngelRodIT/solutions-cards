import type { SkillSlug, SupportLevelId } from "../skills.ts";
import { FACT_IDS } from "./sample-case.ts";
import {
  buildPracticeTemplate,
  extractLiteralTechnicalTerms,
  resolveTemplateAttributionMode,
} from "./templates.ts";
import type {
  AttemptCorrection,
  AttemptReview,
  CaseId,
  CommunicatedIdea,
  FactVersionRef,
  PracticeFact,
  PreparedQuestion,
  TemplateAttributionMode,
  TurnKind,
} from "./types.ts";

export const SIMULATED_TUTOR_DISCLAIMER =
  "Revisión de ejemplo, sin evaluación automática";

export interface PrepareQuestionInput {
  readonly caseId?: CaseId;
  readonly skill: SkillSlug;
  readonly targetRole: string;
  readonly confirmedFacts: readonly PracticeFact[];
  readonly seenQuestionIds: readonly string[];
  readonly turnKind: TurnKind;
  readonly factsVersion: number;
}

export interface ReviewAttemptInput {
  readonly caseId?: CaseId;
  readonly question: PreparedQuestion;
  readonly confirmedFacts: readonly PracticeFact[];
  readonly text: string;
  readonly supportUsed: SupportLevelId;
}

export interface TextTutor {
  readonly id: string;
  readonly mode: "simulated" | "bedrock";
  readonly disclaimer: string;
  prepareQuestion(input: PrepareQuestionInput): PreparedQuestion;
  reviewAttempt(input: ReviewAttemptInput): AttemptReview;
}

interface EvidenceRule {
  /** Quién puede ser el sujeto según la atribución del hecho. */
  readonly agent: "self" | "team";
  /** Sujeto y verbo, juntos, al principio de su cláusula. */
  readonly predicate: RegExp;
  /** Lo que tiene que aparecer en esa misma cláusula. */
  readonly object: readonly RegExp[];
  /** Lo que puede estar en cualquier parte de la frase. */
  readonly context: readonly RegExp[];
  /** Cláusula de contexto admitida aunque tenga otro sujeto gramatical. */
  readonly contextClause?: RegExp;
  readonly forbiddenPatterns: readonly RegExp[];
}

interface CuratedFactSegment {
  readonly fact: PracticeFact;
  readonly sentenceEn: string;
  readonly keywordsEn: readonly string[];
  readonly evidenceRule: EvidenceRule;
}

const REDUCE_VERBS = "reduc\\w*|cut\\w*|lower\\w*|improv\\w*|decreas\\w*";

/** Negación hasta dos palabras antes del verbo: «did not add», «haven't added», «never actually reduced». */
function negated(verbs: string): RegExp {
  return new RegExp(
    `(?:\\b(?:not|never)|n['’]t|\\bdidnt)\\b(?:\\s+\\w+){0,2}?\\s+(?:${verbs})\\b`,
    "i",
  );
}

// El sujeto va pegado al verbo: ante otro sujeto o duda, la idea no cuenta.
function selfDid(verbs: string): RegExp {
  return new RegExp(
    `\\bI(?:['’]ve)?(?:\\s+(?:have|had|also|then|was|successfully|personally|finally))*\\s+(?:${verbs})\\b`,
    "i",
  );
}

function teamDid(verbs: string): RegExp {
  return new RegExp(
    `\\b(?:we|(?:my|our|the)\\s+team)(?:['’]ve)?(?:\\s+(?:have|has|had|also|then|successfully|finally))*\\s+(?:${verbs})\\b`,
    "i",
  );
}

/** Con un hecho propio, nombrar a otra persona deja la autoría en duda. */
const SOMEONE_ELSE: readonly RegExp[] = [
  /\b(?:colleagues?|co-?workers?|teammates?|team|we|he|she|they|manager|boss|friends?|someone|somebody)\b/i,
];

const REDUCED = "reduced|reducing|cut|lowered|improved|decreased";
const RESPONSE_TIME = /(?:response\s+times?|latency)(?![\w'’-])/;

const SAMPLE_FACT_ID_SET = new Set<string>(Object.values(FACT_IDS));

function isSampleCaseInput(
  caseId: CaseId | undefined,
  facts: readonly PracticeFact[],
): boolean {
  if (caseId === "custom") {
    return false;
  }
  if (caseId === "daniela-rios") {
    return true;
  }
  return facts.some((fact) => SAMPLE_FACT_ID_SET.has(fact.id));
}

function buildCuratedFactSegment(
  fact: PracticeFact,
): CuratedFactSegment | null {
  const trimmed = fact.text.trim();
  const isDefault = trimmed === fact.defaultText.trim();

  if (fact.id === FACT_IDS.roleSince2021 && isDefault) {
    return {
      fact,
      sentenceEn: "I’ve worked as a backend developer since 2021.",
      keywordsEn: ["backend developer", "since 2021"],
      evidenceRule: {
        agent: "self",
        predicate:
          /\bI(?:['’]m|\s+am|\s+was|\s+work(?:ed)?\s+as|(?:['’]ve|\s+have)\s+(?:been(?:\s+working\s+as)?|worked\s+as))\s+(?:an?\s+)?(?:(?:senior|junior)\s+)?back-?end\s+(?:developer|engineer|dev)\b/i,
        object: [],
        context: [/\b2021\b/],
        forbiddenPatterns: [negated("work\\w*|been"), ...SOMEONE_ELSE],
      },
    };
  }

  if (fact.id === FACT_IDS.paymentsMigration && isDefault) {
    return {
      fact,
      sentenceEn:
        "I migrated the payments service from a monolith to a Node.js API.",
      keywordsEn: ["migrated", "payments", "Node.js API"],
      evidenceRule: {
        agent: "self",
        predicate: selfDid("migrat(?:ed|e|ing)|moved|transitioned|rebuilt"),
        object: [
          /payments?(?:\s+processing)?(?:\s+(?:service|api|system|monolith|backend|platform|module|app|application|microservice|gateway))?(?![\w'’-])/,
        ],
        context: [/\b(node(?:\.js)?|api|monolith)\b/i],
        forbiddenPatterns: [
          negated("migrat\\w*|mov\\w+|transition\\w*|rebuil\\w+"),
          ...SOMEONE_ELSE,
        ],
      },
    };
  }

  if (fact.id === FACT_IDS.postgresIndexes && isDefault) {
    return {
      fact,
      sentenceEn: "Queries were slow, so I added indexes in PostgreSQL.",
      keywordsEn: ["slow queries", "added indexes", "PostgreSQL"],
      evidenceRule: {
        agent: "self",
        predicate: selfDid("added|created|built|implemented|introduced"),
        object: [/index(?:es)?(?![\w'’-])/],
        context: [
          /\b(?:slow\s+quer(?:y|ies)|quer(?:y|ies)\s+(?:were|was|became)\s+slow)\b/i,
          /\bpostgres(?:ql)?\b/i,
        ],
        contextClause:
          /^(?:there\s+were\s+slow\s+queries|(?:(?:the|our|my)\s+)?(?:(?:database|sql|postgres(?:ql)?)\s+)?(?:slow\s+)?quer(?:y|ies)\s+(?:were|was|became)\s+(?:(?:too|very)\s+)?slow)(?:\s+in\s+postgres(?:ql)?)?[.!?]*$/i,
        forbiddenPatterns: [
          negated("add\\w*|creat\\w*|buil\\w+|implement\\w*|introduc\\w*"),
          /\b(?:no|without)\s+(?:\w+\s+)?index/i,
          ...SOMEONE_ELSE,
        ],
      },
    };
  }

  if (fact.id === FACT_IDS.responseTime) {
    if (trimmed === "Reduje el tiempo de respuesta.") {
      return {
        fact,
        sentenceEn: "I reduced response time.",
        keywordsEn: ["I reduced", "response time"],
        evidenceRule: {
          agent: "self",
          predicate: selfDid(REDUCED),
          object: [RESPONSE_TIME],
          context: [],
          forbiddenPatterns: [negated(REDUCE_VERBS), ...SOMEONE_ELSE],
        },
      };
    }
    if (trimmed === "El equipo redujo el tiempo de respuesta.") {
      return {
        fact,
        sentenceEn: "The team reduced response time.",
        keywordsEn: ["the team", "response time"],
        evidenceRule: {
          agent: "team",
          predicate: teamDid(REDUCED),
          object: [RESPONSE_TIME],
          context: [],
          forbiddenPatterns: [
            negated(REDUCE_VERBS),
            /\b(?:another|other|their|his|her)\s+team\b/i,
          ],
        },
      };
    }
  }

  return null;
}

function onlyConfirmedFacts(
  facts: readonly PracticeFact[],
): readonly PracticeFact[] {
  return facts.filter(
    (fact) => fact.status === "confirmado" && fact.text.trim().length > 0,
  );
}

function selectFactsForQuestion(
  skill: SkillSlug,
  turnKind: TurnKind,
  confirmed: readonly PracticeFact[],
  isSampleCase: boolean,
): readonly PracticeFact[] {
  if (!isSampleCase) {
    if (confirmed.length <= 3) {
      return confirmed;
    }
    if (turnKind === "transferencia") {
      return confirmed.slice(-2);
    }
    return confirmed.slice(0, 3);
  }

  const byId = new Map(confirmed.map((fact) => [fact.id, fact]));
  const pick = (ids: readonly string[]): PracticeFact[] => {
    const selected: PracticeFact[] = [];
    for (const id of ids) {
      const found = byId.get(id);
      if (found !== undefined) {
        selected.push(found);
      }
    }
    return selected;
  };

  let chosen: PracticeFact[];
  switch (skill) {
    case "presentarse":
      chosen =
        turnKind === "transferencia"
          ? pick([FACT_IDS.paymentsMigration, FACT_IDS.responseTime])
          : pick([FACT_IDS.roleSince2021, FACT_IDS.paymentsMigration]);
      break;
    case "explicar-proyecto":
      chosen =
        turnKind === "transferencia"
          ? pick([FACT_IDS.postgresIndexes, FACT_IDS.responseTime])
          : pick([
              FACT_IDS.paymentsMigration,
              FACT_IDS.postgresIndexes,
              FACT_IDS.responseTime,
            ]);
      break;
    default: {
      const _exhaustive: never = skill;
      return _exhaustive;
    }
  }

  if (chosen.length === 0) {
    return confirmed.slice(0, 2);
  }
  return chosen;
}

function buildQuestionMetadata(
  skill: SkillSlug,
  turnKind: TurnKind,
  seenQuestionIds: readonly string[],
  isSampleCase: boolean,
  chosenFacts: readonly PracticeFact[],
  useTemplate: boolean,
): {
  readonly id: string;
  readonly intent: string;
  readonly promptEn: string;
  readonly promptEs: string;
} {
  const isTransfer = turnKind === "transferencia";
  const unseen = (base: string) =>
    seenQuestionIds.includes(base) ? `${base}-2` : base;

  switch (skill) {
    case "presentarse": {
      if (!isTransfer) {
        return {
          id: "presentarse-base",
          intent: "presentacion-general",
          promptEn: "Tell me about yourself.",
          promptEs: "Háblame de ti.",
        };
      }
      if (!useTemplate) {
        return {
          id: unseen("presentarse-transfer"),
          intent: "resumir-experiencia-clave",
          promptEn: "What have you worked on recently?",
          promptEs: "¿En qué has trabajado recientemente?",
        };
      }
      return {
        id: unseen("presentarse-transfer"),
        intent: "destacar-una-experiencia",
        promptEn: "Which part of your experience would you like to highlight?",
        promptEs: "¿Qué parte de tu experiencia quieres destacar?",
      };
    }
    case "explicar-proyecto": {
      if (!isTransfer) {
        return {
          id: "proyecto-base",
          intent: "explicar-proyecto-principal",
          promptEn: "Tell me about a project you worked on.",
          promptEs: "Cuéntame de un proyecto en el que trabajaste.",
        };
      }
      const hasUneditedPostgresFact =
        isSampleCase &&
        chosenFacts.some(
          (fact) =>
            fact.id === FACT_IDS.postgresIndexes &&
            fact.text.trim() === fact.defaultText.trim(),
        );
      if (hasUneditedPostgresFact) {
        return {
          id: unseen("proyecto-transfer"),
          intent: "explicar-solucion-tecnica",
          promptEn: "How did you deal with slow queries?",
          promptEs: "¿Cómo abordaste las consultas lentas?",
        };
      }

      return {
        id: unseen("proyecto-transfer-custom"),
        intent: "aportar-experiencia-a-proyecto-nuevo",
        promptEn:
          "Which part of your experience would you bring to a new project?",
        promptEs: "¿Qué parte de tu experiencia aportarías a un proyecto nuevo?",
      };
    }
    default: {
      const _exhaustive: never = skill;
      return _exhaustive;
    }
  }
}

// Dónde puede empezar otra cláusula. «since» no corta: suele llevar una fecha.
const CLAUSE_BREAK_RE =
  /[,;:()[\]"“”«»—–]|\s[-&+/|=]\s|\b(?:and|but|while|whilst|whereas|although|though|because|so|when|if|unless|until|which|who|that|where|or|yet|however|plus)\b/i;
// Otro verbo conjugado significa que hay otra acción, quizá de otra persona.
const VERB_RE =
  /\b(?:(?!(?:speed|need|feed|seed|shed|bed|red)\b)\w+ed|was|were|is|are|am|did|does|has|have|had|made|got|took|built|rebuilt|cut|led|ran|wrote|saw|said|told|thought|went|came|gave|found|kept|left|will|would|can|could|should|might|may|must|reduces|lowers|improves|decreases|migrates|adds|creates|fixes)\b/i;
const LEAD_IN =
  "(?:in|on|at|for|with|without|from|to|by|of|since|until|during|using|as|after|before|over|into|per|around|about|within|across|last|this|next|first|finally|later|then|also|yesterday|recently|personally|actually)";
const LEAD_IN_RE = new RegExp(`^${LEAD_IN}\\b`, "i");
const SUBJECT_START = {
  self: /^I\b/,
  team: /^(?:we|(?:my|our|the)\s+team)\b/i,
} as const;

// Preguntas, deseos e hipótesis no afirman nada.
const NOT_A_CLAIM: readonly RegExp[] = [
  /\?\s*$/,
  /\b(?:if|unless|whether|wish|hope|want|would|could|might|should|will)\b/i,
];
// El objeto tiene que seguir al verbo: entre medias solo caben estas palabras.
const OBJECT_LEAD_IN =
  "^\\s*(?:(?:the|a|an|our|my|its|some|several|new|few|two|three|four|five|all|missing|composite|average|overall|main|entire|whole|legacy|old|api|server|service|database|sql|postgres(?:ql)?|query|page|load|p9\\d)\\s+){0,4}";

// Tras el objeto solo puede venir el final o un complemento: si sigue otro
// sustantivo («response time targets»), el objeto es otro.
const OBJECT_END_RE =
  /^(?:[.!]*$|\s+(?:by|in|on|at|for|of|from|to|with|without|across|since|during|using|under|over|after|before|until|into|per|around|about|within|significantly|considerably|substantially|successfully|greatly|drastically|too|also|myself|last|this|next|yesterday|recently|as\s+well|a\s+lot)\b(?!-)|\s+\d)/i;

/** Sin verbo, sin gerundio y sin nombres propios no hay a quién atribuirlo. */
function isPlainPhrase(text: string): boolean {
  return (
    text.length === 0 ||
    (LEAD_IN_RE.test(text) &&
      !VERB_RE.test(text) &&
      !/\b(?!using\b)\w{3,}ing\b/i.test(text) &&
      !/\s[A-Z][a-z]+\b(?!\.)/.test(text))
  );
}

function isSubjectClause(clause: string, rule: EvidenceRule): boolean {
  const match = rule.predicate.exec(clause);
  if (match === null) {
    return false;
  }
  const before = clause.slice(0, match.index).trim();
  const after = clause.slice(match.index + match[0].length);
  if (!isPlainPhrase(before) || VERB_RE.test(after)) {
    return false;
  }
  // Sin objeto aparte, el predicado ya lo incluye y lo que sigue es su cola.
  if (rule.object.length === 0) {
    return OBJECT_END_RE.test(after);
  }
  return rule.object.every((pattern) => {
    const found = new RegExp(
      `${OBJECT_LEAD_IN}(?:${pattern.source})`,
      "i",
    ).exec(after);
    return found !== null && OBJECT_END_RE.test(after.slice(found[0].length));
  });
}

/** Otra cláusula solo vale si no puede estar hablando de otra persona. */
function isHarmlessClause(clause: string, rule: EvidenceRule): boolean {
  if (rule.contextClause?.test(clause) === true || isPlainPhrase(clause)) {
    return true;
  }
  const subject = SUBJECT_START[rule.agent].exec(clause);
  if (subject === null) {
    return false;
  }
  const rest = clause.slice(subject[0].length);
  const verbs = rest.match(new RegExp(VERB_RE.source, "gi")) ?? [];
  return verbs.length <= 1 && !/\s[A-Z][a-z]+\b(?!\.)/.test(rest);
}

function findEvidenceFragment(
  text: string,
  rule: EvidenceRule,
): string | undefined {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  return sentences.find((sentence) => {
    if (
      NOT_A_CLAIM.some((pattern) => pattern.test(sentence)) ||
      rule.forbiddenPatterns.some((pattern) => pattern.test(sentence)) ||
      !rule.context.every((pattern) => pattern.test(sentence))
    ) {
      return false;
    }
    const clauses = sentence
      // «I designed and migrated»: dos verbos del mismo sujeto
      .replace(/\b(I|we)\s+\w+ed\s+and\s+(?=\w+ed\b)/gi, "$1 ")
      .split(CLAUSE_BREAK_RE)
      .map((clause) => clause.trim().replace(/[.!?]+$/, ""));
    const main = clauses.findIndex((clause) => isSubjectClause(clause, rule));
    return (
      main >= 0 &&
      clauses.every(
        (clause, index) => index === main || isHarmlessClause(clause, rule),
      )
    );
  });
}

function matchCaseFirstChar(source: string, replacement: string): string {
  const first = source[0];
  if (first !== undefined && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function detectKnownCorrections(
  text: string,
  confirmed: readonly PracticeFact[],
  isSampleCase: boolean,
  attributionMode: TemplateAttributionMode,
): readonly AttemptCorrection[] {
  const corrections: AttemptCorrection[] = [];

  const migrateMatch = text.match(/\bI migrate\b/i);
  if (migrateMatch !== null) {
    corrections.push({
      before: migrateMatch[0],
      after: "I migrated",
      reason: "Usa el pasado para una acción que ya terminaste.",
    });
  }

  const queriesWasMatch = text.match(/\bqueries was\b/i);
  if (queriesWasMatch !== null) {
    corrections.push({
      before: queriesWasMatch[0],
      after: matchCaseFirstChar(queriesWasMatch[0], "queries were"),
      reason: "«Queries» es plural. Usa «were».",
    });
  }

  const workSinceMatch = text.match(/\bI work\b[^.!?\n]*\bsince\s+\d{4}\b/i);
  if (workSinceMatch !== null) {
    corrections.push({
      before: workSinceMatch[0],
      after: workSinceMatch[0].replace(/\bI work\b/i, "I have worked"),
      reason: "Empezaste en esa fecha y sigues ahí. Usa «have worked».",
    });
  }

  const dependsOfMatch = text.match(/\bdepends of\b/i);
  if (dependsOfMatch !== null) {
    corrections.push({
      before: dependsOfMatch[0],
      after: matchCaseFirstChar(dependsOfMatch[0], "depends on"),
      reason: "Después de «depends» se usa «on».",
    });
  }

  const putIndexesMatch = text.match(/\bI put indexes\b/i);
  if (putIndexesMatch !== null) {
    corrections.push({
      before: putIndexesMatch[0],
      after: "I added indexes",
      reason: "«Add indexes» expresa con más precisión la acción técnica.",
    });
  }

  if (isSampleCase) {
    const responseFact = confirmed.find(
      (fact) => fact.id === FACT_IDS.responseTime,
    );
    if (responseFact !== undefined) {
      if (responseFact.text.trim() === "El equipo redujo el tiempo de respuesta.") {
        const selfReducedMatch = text.match(/\bI reduced response time\b/i);
        if (selfReducedMatch !== null) {
          corrections.push({
            before: selfReducedMatch[0],
            after: "The team reduced response time",
            reason:
              "Confirmaste que el logro fue del equipo. Ajusta el sujeto para respetar tus hechos.",
          });
        }
      } else if (responseFact.text.trim() === "Reduje el tiempo de respuesta.") {
        const teamReducedMatch = text.match(/\bthe team reduced response time\b/i);
        if (teamReducedMatch !== null) {
          corrections.push({
            before: teamReducedMatch[0],
            after: "I reduced response time",
            reason:
              "Confirmaste que el resultado fue tuyo. Usa «I» para atribuirte ese logro.",
          });
        }
      }
    }
  } else if (attributionMode === "team" && !/\b(?:team|we)\b/i.test(text)) {
    const soloClaimMatch = text.match(
      /\bI\s+(built|migrated|reduced|created|developed|implemented|improved|designed|launched|automated|led)\b/i,
    );
    if (soloClaimMatch !== null) {
      const verb = soloClaimMatch[1] ?? "worked on";
      corrections.push({
        before: soloClaimMatch[0],
        after: `my team ${verb.toLowerCase()}`,
        reason:
          "Confirmaste que los hechos de esta pregunta fueron del equipo. Usa «my team» para no atribuírtelos solo a ti.",
      });
    }
  }

  // Garantiza invariante: toda corrección señala un fragmento exacto presente en la respuesta original
  return corrections.filter((item) => item.before.length > 0 && text.includes(item.before));
}

function buildNextTurnTip(
  question: PreparedQuestion,
  confirmed: readonly PracticeFact[],
  isSampleCase: boolean,
  attributionMode: TemplateAttributionMode,
): string {
  if (!isSampleCase || question.template !== undefined) {
    if (attributionMode === "team") {
      return "Recuerda usar «my team» para los logros del equipo y mantener frases cortas basadas en tus hechos confirmados.";
    }
    if (attributionMode === "mixed") {
      return "Separa lo que hiciste tú («I») de lo que logró el equipo («my team») usando tus hechos confirmados.";
    }
    if (question.turnKind === "transferencia") {
      return "Elige uno de tus hechos confirmados y explica en frases cortas por qué importa.";
    }
    return question.skill === "presentarse"
      ? "Empieza por tu rol actual y conecta uno de tus hechos confirmados en frases breves."
      : "Explica qué problema había, qué hiciste tú y qué cambió usando tus hechos confirmados.";
  }

  const responseFact = confirmed.find(
    (fact) => fact.id === FACT_IDS.responseTime,
  );

  if (question.turnKind === "transferencia") {
    return question.intent === "explicar-solucion-tecnica"
      ? "Conecta tu acción principal con el problema que resolviste usando frases cortas."
      : "Elige uno de tus hechos confirmados y explica en frases cortas por qué importa.";
  }

  switch (question.skill) {
    case "presentarse":
      return "Empieza por tu puesto y menciona desde cuándo trabajas en eso antes de pasar al proyecto.";
    case "explicar-proyecto":
      if (responseFact !== undefined) {
        return `Recuerda mencionar el resultado confirmado: ${responseFact.text}`;
      }
      return "Conecta el problema técnico con tu acción usando «so» en una frase corta.";
    default: {
      const _exhaustive: never = question.skill;
      return _exhaustive;
    }
  }
}

export const simulatedTextTutor: TextTutor = {
  id: "simulated-v1",
  mode: "simulated",
  disclaimer: SIMULATED_TUTOR_DISCLAIMER,

  prepareQuestion(input: PrepareQuestionInput): PreparedQuestion {
    const confirmed = onlyConfirmedFacts(input.confirmedFacts);
    const sampleCase = isSampleCaseInput(input.caseId, confirmed);
    const chosenFacts = selectFactsForQuestion(
      input.skill,
      input.turnKind,
      confirmed,
      sampleCase,
    );

    const curatedSegments: CuratedFactSegment[] = [];
    const untranslatedFacts: string[] = [];

    for (const fact of chosenFacts) {
      const curated = sampleCase ? buildCuratedFactSegment(fact) : null;
      if (curated !== null) {
        curatedSegments.push(curated);
      } else {
        untranslatedFacts.push(fact.text);
      }
    }

    const attributionMode = resolveTemplateAttributionMode(chosenFacts);
    const useTemplate = curatedSegments.length === 0 && chosenFacts.length > 0;
    const meta = buildQuestionMetadata(
      input.skill,
      input.turnKind,
      input.seenQuestionIds,
      sampleCase,
      chosenFacts,
      useTemplate,
    );

    const sourceFactVersions: readonly FactVersionRef[] = chosenFacts.map(
      (fact) => ({
        factId: fact.id,
        version: fact.version,
      }),
    );

    const template = useTemplate
      ? buildPracticeTemplate(input.skill, input.turnKind, attributionMode)
      : undefined;

    const technicalKeywords = useTemplate
      ? extractLiteralTechnicalTerms(chosenFacts)
      : [];

    const keywordsEn = template !== undefined
      ? [...template.connectorKeywordsEn, ...technicalKeywords]
      : curatedSegments.flatMap((segment) => segment.keywordsEn);

    return {
      id: meta.id,
      skill: input.skill,
      turnKind: input.turnKind,
      intent: meta.intent,
      promptEn: meta.promptEn,
      promptEs: meta.promptEs,
      expectedIdeas: chosenFacts.map((fact) => fact.text),
      fullSentenceEn: curatedSegments
        .map((segment) => segment.sentenceEn)
        .join(" "),
      template,
      keywordsEn,
      technicalKeywords,
      untranslatedFacts,
      factsVersion: input.factsVersion,
      sourceFactVersions,
    };
  },

  reviewAttempt(input: ReviewAttemptInput): AttemptReview {
    const confirmed = onlyConfirmedFacts(input.confirmedFacts);
    const sampleCase = isSampleCaseInput(input.caseId, confirmed);
    const originalText = input.text.trim();

    const usedFactIds = new Set(
      input.question.sourceFactVersions.map((ref) => ref.factId),
    );
    const relevantFacts = confirmed.filter((fact) => usedFactIds.has(fact.id));
    const attributionMode = resolveTemplateAttributionMode(relevantFacts);

    const corrections = detectKnownCorrections(
      originalText,
      confirmed,
      sampleCase,
      attributionMode,
    );

    const communicatedIdeas: CommunicatedIdea[] = [];

    if (sampleCase) {
      for (const fact of relevantFacts) {
        const segment = buildCuratedFactSegment(fact);
        if (segment === null) {
          continue;
        }
        const evidenceFragment = findEvidenceFragment(
          originalText,
          segment.evidenceRule,
        );
        if (evidenceFragment !== undefined) {
          communicatedIdeas.push({
            idea: fact.text,
            evidenceFragment,
          });
        }
      }
    }

    return {
      tutorMode: "simulated",
      disclaimer: SIMULATED_TUTOR_DISCLAIMER,
      outcomeKind:
        corrections.length > 0 ? "corrections_found" : "reference_comparison",
      originalText,
      communicatedIdeas,
      corrections,
      referenceSentenceEn: sampleCase ? input.question.fullSentenceEn : "",
      template: input.question.template,
      untranslatedFacts: input.question.untranslatedFacts,
      nextTurnTip: buildNextTurnTip(
        input.question,
        confirmed,
        sampleCase,
        attributionMode,
      ),
    };
  },
};
