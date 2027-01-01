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
  readonly requiredPatterns: readonly RegExp[];
  readonly forbiddenPatterns?: readonly RegExp[];
  readonly requireSameSentence: boolean;
}

interface CuratedFactSegment {
  readonly fact: PracticeFact;
  readonly sentenceEn: string;
  readonly keywordsEn: readonly string[];
  readonly evidenceRule: EvidenceRule;
}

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
        requiredPatterns: [
          /\bback-?end\b/i,
          /\b(developer|engineer|dev)\b/i,
          /\b2021\b/,
        ],
        forbiddenPatterns: [
          /\b(?:not|never|haven'?t|have\s+not|don'?t|do\s+not)\s+(?:worked|work|been)\b/i,
        ],
        requireSameSentence: true,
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
        requiredPatterns: [
          /\b(migrat(?:ed|e|ing)|moved|transitioned|rebuilt)\b/i,
          /\bpayments?\b/i,
          /\b(node(?:\.js)?|api|monolith)\b/i,
        ],
        forbiddenPatterns: [
          /\b(?:didn'?t|did\s+not|never|not)\s+(?:migrate|move|transition|rebuild)\b/i,
          /\b(?:the\s+|my\s+)?team\b[^.!?\n]*\b(?:migrated|moved|transitioned|rebuilt)\b/i,
        ],
        requireSameSentence: true,
      },
    };
  }

  if (fact.id === FACT_IDS.postgresIndexes && isDefault) {
    return {
      fact,
      sentenceEn: "Queries were slow, so I added indexes in PostgreSQL.",
      keywordsEn: ["slow queries", "added indexes", "PostgreSQL"],
      evidenceRule: {
        requiredPatterns: [
          /\b(?:slow\s+quer(?:y|ies)|quer(?:y|ies)\s+(?:were|was|became)\s+slow)\b/i,
          /\bI\b[^.!?\n]*\b(?:added|created|built|implemented|introduced)\b[^.!?\n]*\bindex(?:es)?\b/i,
          /\bpostgres(?:ql)?\b/i,
        ],
        forbiddenPatterns: [
          /\b(?:didn'?t|did\s+not|never|not)\s+(?:add|create|build|implement|introduce)\b/i,
        ],
        requireSameSentence: true,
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
          requiredPatterns: [
            /\bI\b/,
            /\b(reduc(?:ed|ing)|cut|lowered|improved|decreased)\b/i,
            /\b(response\s+times?|latency)\b/i,
          ],
          forbiddenPatterns: [
            /\b(the\s+|my\s+)?team\b[^.!?\n]*\b(reduc(?:ed|ing)|cut|lowered|improved|decreased)\b/i,
            /\b(?:didn'?t|did\s+not|never|not)\s+(?:reduce|cut|lower|improve|decrease)\b/i,
          ],
          requireSameSentence: true,
        },
      };
    }
    if (trimmed === "El equipo redujo el tiempo de respuesta.") {
      return {
        fact,
        sentenceEn: "The team reduced response time.",
        keywordsEn: ["the team", "response time"],
        evidenceRule: {
          requiredPatterns: [
            /\b(team|we)\b/i,
            /\b(reduc(?:ed|ing)|cut|lowered|improved|decreased)\b/i,
            /\b(response\s+times?|latency)\b/i,
          ],
          forbiddenPatterns: [
            /\b(?:didn'?t|did\s+not|never|not)\s+(?:reduce|cut|lower|improve|decrease)\b/i,
          ],
          requireSameSentence: true,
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
  attributionMode: TemplateAttributionMode,
): {
  readonly id: string;
  readonly intent: string;
  readonly promptEn: string;
  readonly promptEs: string;
} {
  const isTransfer = turnKind === "transferencia";
  const singleFact = chosenFacts.length <= 1;

  switch (skill) {
    case "presentarse": {
      if (isTransfer) {
        const candidateId = seenQuestionIds.includes("presentarse-transfer")
          ? "presentarse-transfer-2"
          : "presentarse-transfer";
        if (!isSampleCase && attributionMode === "team") {
          return {
            id: candidateId,
            intent: "resumir-trabajo-de-equipo",
            promptEn: "What has your team worked on recently?",
            promptEs: "¿En qué ha trabajado tu equipo recientemente?",
          };
        }
        return {
          id: candidateId,
          intent: "resumir-experiencia-clave",
          promptEn: "What have you worked on recently?",
          promptEs: "¿En qué has trabajado recientemente?",
        };
      }
      return {
        id: "presentarse-base",
        intent: "presentacion-general",
        promptEn: "Tell me about yourself.",
        promptEs: "Háblame de ti.",
      };
    }
    case "explicar-proyecto": {
      if (isTransfer) {
        const hasUneditedPostgresFact =
          isSampleCase &&
          chosenFacts.some(
            (fact) =>
              fact.id === FACT_IDS.postgresIndexes &&
              fact.text.trim() === fact.defaultText.trim(),
          );
        if (hasUneditedPostgresFact) {
          const candidateId = seenQuestionIds.includes("proyecto-transfer")
            ? "proyecto-transfer-2"
            : "proyecto-transfer";
          return {
            id: candidateId,
            intent: "explicar-solucion-tecnica",
            promptEn: "How did you deal with slow queries?",
            promptEs: "¿Cómo abordaste las consultas lentas?",
          };
        }

        const candidateId = seenQuestionIds.includes("proyecto-transfer-custom")
          ? "proyecto-transfer-custom-2"
          : "proyecto-transfer-custom";

        if (attributionMode === "team") {
          return {
            id: candidateId,
            intent: "explicar-reto-de-equipo",
            promptEn:
              "What challenge did your team face, and how did your team handle it?",
            promptEs: "¿Qué reto enfrentó tu equipo y cómo lo abordó?",
          };
        }

        if (singleFact) {
          return {
            id: candidateId,
            intent: "explicar-enfoque-tecnico",
            promptEn: "Why was that work needed, and how did you approach it?",
            promptEs: "¿Por qué hacía falta ese trabajo y cómo lo abordaste?",
          };
        }

        return {
          id: candidateId,
          intent: "explicar-reto-tecnico",
          promptEn:
            "What technical challenge did you face in that project, and how did you handle it?",
          promptEs:
            "¿Qué reto técnico enfrentaste en ese proyecto y cómo lo abordaste?",
        };
      }
      return {
        id: "proyecto-base",
        intent: "explicar-proyecto-principal",
        promptEn: "Tell me about a project you worked on.",
        promptEs: "Cuéntame de un proyecto en el que trabajaste.",
      };
    }
    default: {
      const _exhaustive: never = skill;
      return _exhaustive;
    }
  }
}

function matchesRule(text: string, rule: EvidenceRule): boolean {
  if (
    rule.forbiddenPatterns !== undefined &&
    rule.forbiddenPatterns.some((pattern) => pattern.test(text))
  ) {
    return false;
  }
  return rule.requiredPatterns.every((pattern) => pattern.test(text));
}

function findEvidenceFragment(
  text: string,
  rule: EvidenceRule,
): string | undefined {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  for (const sentence of sentences) {
    if (matchesRule(sentence, rule)) {
      return sentence;
    }
  }

  if (!rule.requireSameSentence && matchesRule(text, rule)) {
    const matchedSentences = sentences.filter((sentence) =>
      rule.requiredPatterns.some((pattern) => pattern.test(sentence)),
    );
    return matchedSentences.length > 0
      ? matchedSentences.join(" ")
      : text.trim();
  }

  return undefined;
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
      return "Conecta el reto que elegiste con tu acción concreta usando frases cortas basadas en tus hechos confirmados.";
    }
    return question.skill === "presentarse"
      ? "Empieza por tu rol actual y conecta uno de tus hechos confirmados en frases breves."
      : "Explica qué problema había, qué hiciste tú y qué cambió usando tus hechos confirmados.";
  }

  const responseFact = confirmed.find(
    (fact) => fact.id === FACT_IDS.responseTime,
  );

  if (question.turnKind === "transferencia") {
    return "Conecta tu acción principal con el problema que resolviste usando frases cortas.";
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
    const meta = buildQuestionMetadata(
      input.skill,
      input.turnKind,
      input.seenQuestionIds,
      sampleCase,
      chosenFacts,
      attributionMode,
    );

    const sourceFactVersions: readonly FactVersionRef[] = chosenFacts.map(
      (fact) => ({
        factId: fact.id,
        version: fact.version,
      }),
    );

    const useTemplate = curatedSegments.length === 0 && chosenFacts.length > 0;
    const template = useTemplate
      ? buildPracticeTemplate(input.skill, input.turnKind, attributionMode)
      : undefined;

    const technicalKeywords = useTemplate
      ? extractLiteralTechnicalTerms(chosenFacts)
      : [];

    const keywordsEn = useTemplate && template !== undefined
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
