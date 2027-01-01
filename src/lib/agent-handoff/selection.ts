import { TEAM_NOTE, type AgentFact } from "./message.ts";
import { comparisonKey } from "./text.ts";
import type { AgentFault } from "./types.ts";

export type SummaryOrigin = "pegado" | "ejemplo";

/** Fallo elegido por la persona; la segunda parte del issue lo guardará. */
export interface ChosenFault extends AgentFault {
  readonly origin: SummaryOrigin;
  /** Hecho confirmado que coincide con «FALTÓ», si lo hay. */
  readonly factId?: string;
}

export function matchConfirmedFact(
  missed: string,
  facts: readonly AgentFact[],
): AgentFact | undefined {
  const key = comparisonKey(missed.replace(TEAM_NOTE, ""));
  return key.length === 0
    ? undefined
    : facts.find((fact) => comparisonKey(fact.text) === key);
}

export function getChosenFaults(
  faults: readonly AgentFault[],
  chosenIds: ReadonlySet<string>,
  facts: readonly AgentFact[],
  origin: SummaryOrigin,
): readonly ChosenFault[] {
  return faults
    .filter((fault) => chosenIds.has(fault.id))
    .map((fault) => {
      const fact = fault.missed
        ? matchConfirmedFact(fault.missed, facts)
        : undefined;
      return { ...fault, origin, ...(fact ? { factId: fact.id } : {}) };
    });
}
