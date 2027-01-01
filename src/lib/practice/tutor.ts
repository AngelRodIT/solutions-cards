import type { SkillSlug, SupportLevelId } from "../skills.ts";
import { FACT_IDS } from "./sample-case.ts";
import type {
  AttemptCorrection,
  AttemptReview,
  CaseId,
  CommunicatedIdea,
  FactVersionRef,
  PracticeFact,
  PreparedQuestion,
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
          /\b(quer(?:y|ies)|postgres(?:ql)?|database|sql)\b/i,
          /\b(add(?:ed|ing)?|creat(?:ed|ing)?|built|put|used)\b[^.!?\n]*\bindex(?:es)?\b|\bindex(?:es|ing)?\b[^.!?\n]*\b(postgres(?:ql)?|quer(?:y|ies))\b/i,
        ],
        requireSameSentence: false,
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
            /\b(the\s+)?team\b[^.!?\n]*\b(reduc(?:ed|ing)|cut|lowered|improved|decreased)\b/i,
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
): {
  readonly id: string;
  readonly intent: string;
  readonly promptEn: string;
  readonly promptEs: string;
} {
  const isTransfer = turnKind === "transferencia";

  switch (skill) {
    case "presentarse": {
      if (isTransfer) {
        const candidateId = seenQuestionIds.includes("presentarse-transfer")
          ? "presentarse-transfer-2"
          : "presentarse-transfer";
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
        if (!isSampleCase) {
          const candidateId = seenQuestionIds.includes("proyecto-transfer-custom")
            ? "proyecto-transfer-custom-2"
            : "proyecto-transfer-custom";
          return {
            id: candidateId,
            intent: "explicar-reto-tecnico",
            promptEn: "What technical challenge did you face in that project?",
            promptEs: "¿Qué reto técnico enfrentaste en ese proyecto?",
          };
        }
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

function detectKnownCorrections(
  text: string,
  confirmed: readonly PracticeFact[],
  isSampleCase: boolean,
): readonly AttemptCorrection[] {
  const corrections: AttemptCorrection[] = [];

  if (/\bI migrate\b/i.test(text)) {
    corrections.push({
      before: "I migrate",
      after: "I migrated",
      reason: "Usa el pasado para una acción que ya terminaste.",
    });
  }

  if (/\bqueries was\b/i.test(text)) {
    corrections.push({
      before: "Queries was",
      after: "Queries were",
      reason: "«Queries» es plural. Usa «were».",
    });
  }

  if (/\bI work\b[^.!?\n]*\bsince\s+\d{4}\b/i.test(text)) {
    const match = text.match(/\bI work\b[^.!?\n]*\bsince\s+\d{4}\b/i);
    if (match) {
      corrections.push({
        before: match[0],
        after: match[0].replace(/\bI work\b/i, "I have worked"),
        reason: "Empezaste en esa fecha y sigues ahí. Usa «have worked».",
      });
    }
  }

  if (/\bdepends of\b/i.test(text)) {
    corrections.push({
      before: "depends of",
      after: "depends on",
      reason: "Después de «depends» se usa «on».",
    });
  }

  if (/\bI put indexes\b/i.test(text)) {
    corrections.push({
      before: "I put indexes",
      after: "I added indexes",
      reason: "«Add indexes» expresa con más precisión la acción técnica.",
    });
  }

  if (isSampleCase) {
    const responseFact = confirmed.find(
      (fact) => fact.id === FACT_IDS.responseTime,
    );
    if (responseFact !== undefined) {
      if (
        responseFact.text.trim() === "El equipo redujo el tiempo de respuesta." &&
        /\bI reduced response time\b/i.test(text)
      ) {
        corrections.push({
          before: "I reduced response time",
          after: "The team reduced response time",
          reason:
            "Confirmaste que el logro fue del equipo. Ajusta el sujeto para respetar tus hechos.",
        });
      } else if (
        responseFact.text.trim() === "Reduje el tiempo de respuesta." &&
        /\bthe team reduced response time\b/i.test(text)
      ) {
        corrections.push({
          before: "The team reduced response time",
          after: "I reduced response time",
          reason:
            "Confirmaste que el resultado fue tuyo. Usa «I» para atribuirte ese logro.",
        });
      }
    }
  }

  return corrections;
}

function buildNextTurnTip(
  question: PreparedQuestion,
  confirmed: readonly PracticeFact[],
  isSampleCase: boolean,
): string {
  if (!isSampleCase) {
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

    const meta = buildQuestionMetadata(
      input.skill,
      input.turnKind,
      input.seenQuestionIds,
      sampleCase,
    );

    const sourceFactVersions: readonly FactVersionRef[] = chosenFacts.map(
      (fact) => ({
        factId: fact.id,
        version: fact.version,
      }),
    );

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
      keywordsEn: curatedSegments.flatMap((segment) => segment.keywordsEn),
      untranslatedFacts,
      factsVersion: input.factsVersion,
      sourceFactVersions,
    };
  },

  reviewAttempt(input: ReviewAttemptInput): AttemptReview {
    const confirmed = onlyConfirmedFacts(input.confirmedFacts);
    const sampleCase = isSampleCaseInput(input.caseId, confirmed);
    const originalText = input.text.trim();
    const corrections = detectKnownCorrections(
      originalText,
      confirmed,
      sampleCase,
    );

    const usedFactIds = new Set(
      input.question.sourceFactVersions.map((ref) => ref.factId),
    );
    const relevantFacts = confirmed.filter((fact) => usedFactIds.has(fact.id));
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
      untranslatedFacts: input.question.untranslatedFacts,
      nextTurnTip: buildNextTurnTip(input.question, confirmed, sampleCase),
    };
  },
};
