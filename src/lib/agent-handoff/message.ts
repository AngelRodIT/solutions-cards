import type { GuestPracticeState, PracticeFact } from "../practice/types.ts";
import { MAX_FAULTS } from "./limits.ts";
import { detectNameTokens, sanitizeForAgent } from "./sanitize.ts";

export const SUMMARY_HEADER = "SOLUTIONS-CARDS 1";
export const TEAM_NOTE = "(logro del equipo: no lo presentes como solo mío)";

const MAX_ROLE_LENGTH = 120;

export const SUMMARY_FORMAT = `${SUMMARY_HEADER}
DIJE: <mi frase en inglés, tal como la dije>
MEJOR: <cómo decirla mejor en inglés>
POR QUÉ: <motivo breve en español>
TIPO: <gramática, vocabulario, claridad o pronunciación>
FALTÓ: <opcional: un hecho de mi lista que no mencioné, copiado tal cual>`;

export const REPEAT_REQUEST = `Repite el resumen de nuestra conversación en texto plano, con este formato exacto:

${SUMMARY_FORMAT}

Repite el bloque por cada fallo, con una línea en blanco entre bloques. Máximo ${MAX_FAULTS} fallos. No inventes frases que no dije ni completes lo que no sepas.`;

export interface AgentFact {
  readonly id: string;
  readonly text: string;
  readonly team: boolean;
}

export interface AgentContext {
  /** Vacío si no hay un puesto definido. */
  readonly role: string;
  readonly facts: readonly AgentFact[];
  /** Hechos confirmados de los que se quitó nombre o contacto. */
  readonly redactedFacts: number;
}

function isConfirmed(fact: PracticeFact): boolean {
  return (
    fact.status === "confirmado" &&
    !(
      fact.ambiguous &&
      (fact.attribution === "pendiente" || fact.attribution === "descartar")
    )
  );
}

export function buildAgentContext(state: GuestPracticeState): AgentContext {
  const names = detectNameTokens(state);
  const vacancyLines = (state.vacancyText || state.targetRole).split("\n");
  let role = "";
  for (const line of vacancyLines) {
    const clean = sanitizeForAgent(line, names).text;
    if (clean.length > 0) {
      role =
        clean.length > MAX_ROLE_LENGTH
          ? `${clean.slice(0, MAX_ROLE_LENGTH - 1).trimEnd()}…`
          : clean;
      break;
    }
  }

  let redactedFacts = 0;
  const facts: AgentFact[] = [];
  for (const fact of state.facts.filter(isConfirmed)) {
    const clean = sanitizeForAgent(fact.text, names);
    if (clean.changed) {
      redactedFacts += 1;
    }
    if (clean.text.length > 0) {
      facts.push({
        id: fact.id,
        text: clean.text,
        team: fact.attribution === "equipo",
      });
    }
  }

  return { role, facts, redactedFacts };
}

/** `null` si no hay hechos confirmados que enviar. */
export function buildAgentMessage(context: AgentContext): string | null {
  if (context.facts.length === 0) {
    return null;
  }
  const facts = context.facts
    .map(
      (fact, index) =>
        `${index + 1}. ${fact.text}${fact.team ? ` ${TEAM_NOTE}` : ""}`,
    )
    .join("\n");

  return `Quiero ensayar en voz alta una entrevista de trabajo en inglés para este puesto: ${
    context.role || "un puesto de tecnología (sin especificar)"
  }

Mis hechos confirmados. Usa solo estos; no inventes ni supongas otros:
${facts}

Reglas de la entrevista:
- Habla en inglés con frases cortas. Haz una sola pregunta por turno y espera mi respuesta.
- Empieza pidiéndome que me presente y sigue con preguntas sobre mis proyectos.
- Lo que está marcado como logro del equipo es del equipo: no me lo atribuyas solo a mí.
- No me corrijas durante la conversación.
- No me pidas ni repitas mi nombre ni mis datos de contacto.
- No des puntuaciones ni niveles de inglés.
- La entrevista termina cuando yo diga «terminamos».

Cuando diga «terminamos», responde solo con un resumen en texto plano con este formato:

${SUMMARY_FORMAT}

Repite el bloque por cada fallo, con una línea en blanco entre bloques. Máximo ${MAX_FAULTS} fallos, los más útiles. No inventes frases que no dije. Usa «pronunciación» solo si de verdad oíste mi voz.`;
}
