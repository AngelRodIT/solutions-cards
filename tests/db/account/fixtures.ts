import assert from "node:assert/strict";
import {
  createEmptyGuestState,
  createInitialGuestState,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
} from "../../../src/lib/practice/index.ts";

export function apply(
  state: GuestPracticeState,
  actions: readonly GuestAction[],
): GuestPracticeState {
  let minute = 0;
  return actions.reduce((current, action) => {
    minute += 1;
    const result = transitionGuestState(current, action, {
      clock: () => new Date(Date.UTC(2026, 11, 31, 10, minute, 0, 123)),
    });
    assert.equal(result.valid, true, `${action.type}: ${result.reason}`);
    return result.state;
  }, state);
}

function cycle(turns: string): GuestAction[] {
  const answer = (turn: string): GuestAction[] => [
    { type: "UPDATE_DRAFT", draft: `I built a small API, turn ${turn} of ${turns}.` },
    { type: "SUBMIT_ATTEMPT", submissionId: `${turns}-${turn}` },
  ];
  return [
    ...answer("one"),
    { type: "START_RETRY" },
    ...answer("two"),
    { type: "START_TRANSFER" },
    ...answer("three"),
    { type: "COMPLETE_PRACTICE" },
  ];
}

/** CV propio ficticio: un ciclo completo, un hecho sin confirmar y un borrador abierto. */
export function practicedState(): GuestPracticeState {
  const loaded = apply(createEmptyGuestState(), [
    {
      type: "UPDATE_VACANCY",
      vacancyText: "Backend developer\nLINEA-DE-VACANTE que no debe salir del navegador",
    },
    {
      type: "LOAD_CV_PREPARATION",
      fileName: "cv-ficticio-lucia.pdf",
      pages: [
        {
          pageNumber: 1,
          text: "Desarrollé una API de inventario en Go.\nHECHO-PENDIENTE Mantuve un panel de métricas.",
        },
      ],
    },
  ]);
  const confirmed = loaded.facts.filter((fact) => !fact.text.includes("HECHO-PENDIENTE"));
  assert.ok(confirmed.length > 0 && confirmed.length < loaded.facts.length);

  return apply(loaded, [
    ...confirmed.map((fact): GuestAction => ({ type: "CONFIRM_FACT", factId: fact.id })),
    { type: "PROCEED_TO_SKILLS" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    ...cycle("first"),
    { type: "SELECT_SKILL", skill: "presentarse" },
    { type: "UPDATE_DRAFT", draft: "BORRADOR-QUE-NO-SE-GUARDA" },
  ]);
}

export function practicedSampleState(): GuestPracticeState {
  return apply(createInitialGuestState(), [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { type: "PROCEED_TO_SKILLS" },
    { type: "SELECT_SKILL", skill: "presentarse" },
    ...cycle("sample"),
  ]);
}
