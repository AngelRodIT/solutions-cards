import { TEAM_NOTE, type AgentFact } from "./message.ts";
import { comparisonKey } from "./text.ts";
import type { AgentFault, ChosenFault, SummaryOrigin } from "./types.ts";

export type { ChosenFault, SummaryOrigin };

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
