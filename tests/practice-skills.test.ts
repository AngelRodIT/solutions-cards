import assert from "node:assert/strict";
import { test } from "node:test";
import { proposeFactsFromCvPagesWithMeta } from "../src/lib/cv/facts.ts";
import {
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  executeAtomicGuestTransition,
  extractLiteralTechnicalTerms,
  getUnfinishedCycleInfo,
  readGuestStoreMemory,
  serializeGuestState,
  summarizeAttemptFactVersions,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
  type PracticeAttempt,
  type StorageLike,
  type WebLocksLike,
} from "../src/lib/practice/index.ts";
import type { SkillSlug } from "../src/lib/skills.ts";

const SKILLS: readonly SkillSlug[] = ["presentarse", "explicar-proyecto"];

function apply(
  state: GuestPracticeState,
  ...actions: GuestAction[]
): GuestPracticeState {
  return actions.reduce((current, action) => {
    const result = transitionGuestState(current, action);
    assert.equal(result.valid, true, `${action.type}: ${result.reason}`);
    return result.state;
  }, state);
}

/** Estado propio con cada texto confirmado; `equipo` marca los de colaboración. */
function ownState(
  texts: readonly string[],
  teamTexts: readonly string[] = [],
): GuestPracticeState {
  let state = createEmptyGuestState();
  for (const text of [...texts, ...teamTexts]) {
    state = apply(state, {
      type: "ADD_CUSTOM_FACT",
      text,
      confirmImmediately: true,
    });
    const fact = state.facts.at(-1)!;
    if (fact.status === "pendiente") {
      state = apply(state, {
        type: "DECIDE_FACT_ATTRIBUTION",
        factId: fact.id,
        decision: teamTexts.includes(text) ? "equipo" : "yo",
      });
    }
  }
  return state;
}

function danielaState(): GuestPracticeState {
  return apply(createInitialGuestState(), {
    type: "DECIDE_AMBIGUOUS_FACT",
    decision: "yo",
  });
}

function activeStep(state: GuestPracticeState) {
  const { step } = state;
  assert.ok(
    step.kind === "intento" ||
      step.kind === "reintento" ||
      step.kind === "transferencia",
    step.kind,
  );
  return step;
}

function submit(state: GuestPracticeState, text: string): GuestPracticeState {
  const { turnId } = activeStep(state);
  return apply(
    state,
    { type: "UPDATE_DRAFT", draft: text, turnId },
    { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
  );
}

function lastReview(state: GuestPracticeState) {
  assert.equal(state.step.kind, "revision");
  return state.step.kind === "revision"
    ? state.step.attempt.review
    : assert.fail();
}

function fullCycle(state: GuestPracticeState, skill: SkillSlug) {
  const supports: string[] = [];
  const intents: string[] = [];
  let current = apply(state, { type: "SELECT_SKILL", skill });
  for (const next of ["START_RETRY", "START_TRANSFER", null] as const) {
    const step = activeStep(current);
    assert.equal(step.currentSupport, step.maxSupportSeen);
    supports.push(step.maxSupportSeen);
    intents.push(step.question.intent);
    current = submit(current, "I worked on it.");
    if (next !== null) {
      current = apply(current, { type: next });
    }
  }
  current = apply(current, { type: "COMPLETE_PRACTICE" });
  return { state: current, supports, intents };
}

function memoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

const TECH_FACTS = [
  "Automaticé la infraestructura con Terraform y GitHub Actions.",
  "Añadí índices en PostgreSQL para consultas lentas.",
  "Construí la API de facturación en Node.js.",
];

test("frase completa: armazón en inglés con huecos nombrados en español y sin nada traducido", () => {
  for (const skill of SKILLS) {
    const state = apply(ownState(TECH_FACTS), { type: "SELECT_SKILL", skill });
    const { question } = activeStep(state);
    assert.equal(question.fullSentenceEn, "");
    const template = question.template!;
    const slots = template.segments.filter((s) => s.kind === "slot");
    assert.ok(slots.length >= 2);
    assert.equal(template.textEn.split("___").length - 1, slots.length);
    assert.doesNotMatch(
      template.textEn,
      /Terraform|PostgreSQL|Node|índices|facturación|payments|slow/,
    );
    assert.equal(question.sourceFactVersions.length, 3);
  }
  const project = activeStep(
    apply(ownState(TECH_FACTS), {
      type: "SELECT_SKILL",
      skill: "explicar-proyecto",
    }),
  ).question.template!;
  assert.equal(
    project.textEn,
    "I worked on ___. The problem was ___, so I ___. As a result, ___.",
  );
  assert.ok(
    project.segments.some(
      (s) => s.kind === "slot" && s.labelEs === "qué problema había",
    ),
  );
});

test("palabras clave: conectores más los nombres técnicos literales, sin traducir", () => {
  const state = apply(ownState(TECH_FACTS), {
    type: "SELECT_SKILL",
    skill: "explicar-proyecto",
  });
  const { question } = activeStep(state);
  assert.deepEqual(question.technicalKeywords, [
    "GitHub Actions",
    "Terraform",
    "PostgreSQL",
    "API",
    "Node.js",
  ]);
  assert.deepEqual(question.keywordsEn, [
    ...question.template!.connectorKeywordsEn,
    ...question.technicalKeywords!,
  ]);

  const plain = apply(
    ownState(["Organicé la documentación del área de soporte interno."]),
    { type: "SELECT_SKILL", skill: "presentarse" },
  );
  assert.deepEqual(activeStep(plain).question.technicalKeywords, []);
  assert.deepEqual(
    activeStep(plain).question.keywordsEn,
    activeStep(plain).question.template!.connectorKeywordsEn,
  );
});

test("una letra acentuada no parte una palabra española en un falso nombre técnico", () => {
  const [fact] = ownState(["Revisé la métricás y el dígito de la óapi."]).facts;
  assert.deepEqual(extractLiteralTechnicalTerms([fact!]), []);
});

test("el sujeto de la plantilla respeta la atribución: propio, equipo y mezcla", () => {
  const cases = [
    { own: ["Construí la API de pagos en Node.js."], team: [], mode: "individual" },
    { own: [], team: ["Migramos la plataforma de datos."], mode: "team" },
    {
      own: ["Escribí las pruebas de la API de pagos."],
      team: ["Mi equipo migró la plataforma de datos."],
      mode: "mixed",
    },
  ] as const;

  for (const { own, team, mode } of cases) {
    for (const skill of SKILLS) {
      let state = apply(ownState(own, team), { type: "SELECT_SKILL", skill });
      for (const next of ["START_RETRY", "START_TRANSFER", null] as const) {
        const template = activeStep(state).question.template!;
        assert.equal(template.attributionMode, mode);
        const text = template.textEn;
        if (mode === "team") {
          assert.match(text, /my team/i);
          assert.doesNotMatch(text, /\bI\b/);
        } else if (mode === "mixed") {
          assert.match(text, /\bI\b/);
          assert.match(text, /my team/i);
        } else {
          assert.doesNotMatch(text, /team/i);
        }
        if (next !== null) {
          state = apply(submit(state, "We did it."), { type: next });
        }
      }
    }
  }
});

test("primer intento con frase completa, reintento con menos ayuda y pregunta nueva sin pistas", () => {
  for (const base of [danielaState(), ownState(TECH_FACTS)]) {
    for (const skill of SKILLS) {
      const { state, supports } = fullCycle(base, skill);
      assert.deepEqual(supports, [
        "frase-completa",
        "palabras-clave",
        "sin-pistas",
      ]);
      assert.deepEqual(
        state.attempts.map((a) => a.maxSupportSeen),
        supports,
      );
    }
  }
});

test("la pregunta nueva cambia de intención y se puede responder incluso con un solo hecho", () => {
  const single = "Diseñé pruebas automáticas en Playwright para pagos.";
  const states = [
    danielaState(),
    ownState(TECH_FACTS),
    ownState([single]),
    ownState([], ["Migramos la plataforma de datos."]),
  ];
  for (const base of states) {
    for (const skill of SKILLS) {
      const { intents } = fullCycle(base, skill);
      assert.notEqual(intents[2], intents[0]);
    }
  }

  let state = apply(ownState([single]), {
    type: "SELECT_SKILL",
    skill: "explicar-proyecto",
  });
  state = apply(submit(state, "I wrote tests."), { type: "START_RETRY" });
  state = apply(submit(state, "I wrote tests."), { type: "START_TRANSFER" });
  const { question } = activeStep(state);
  assert.equal(
    question.promptEn,
    "Which part of your experience would you bring to a new project?",
  );
  assert.equal(question.sourceFactVersions.length, 1);
});

test("cada corrección señala un fragmento exacto de la respuesta", () => {
  const text =
    "I migrate the API. QUERIES WAS slow and it depends of me. I put indexes.";
  let state = apply(danielaState(), {
    type: "SELECT_SKILL",
    skill: "explicar-proyecto",
  });
  state = submit(state, text);
  const { corrections } = lastReview(state);
  assert.equal(corrections.length, 4);
  for (const correction of corrections) {
    assert.ok(text.includes(correction.before), correction.before);
  }
});

test("no da por comunicada una idea negada ni los índices sin consultas lentas, acción propia y PostgreSQL", () => {
  const unproven = [
    "Queries were slow. I have not added indexes in PostgreSQL.",
    "Slow queries: I haven't added any indexes in PostgreSQL.",
    "For the slow queries I added no indexes in PostgreSQL.",
    "I added indexes in PostgreSQL.",
    "Queries were slow, so the team added indexes in PostgreSQL and I watched.",
    "I used PostgreSQL. Queries were slow and the index was old.",
    "I never migrated the payments service to the Node.js API.",
    "I have not reduced response time.",
  ];
  const ideasFor = (draft: string) => {
    let state = apply(danielaState(), {
      type: "SELECT_SKILL",
      skill: "explicar-proyecto",
    });
    state = submit(state, draft);
    return lastReview(state).communicatedIdeas;
  };
  for (const draft of unproven) {
    assert.deepEqual(ideasFor(draft), [], draft);
  }
  assert.equal(
    ideasFor("Queries were slow, so I added indexes in PostgreSQL.").length,
    1,
  );
  assert.equal(
    ideasFor(
      "I migrated the payments service to a Node.js API without downtime.",
    ).length,
    1,
  );
});

test("intentos con versiones distintas de los hechos se señalan como no comparables", () => {
  let state = fullCycle(ownState(TECH_FACTS), "presentarse").state;
  assert.deepEqual(
    summarizeAttemptFactVersions(state.attempts, state.factsVersion),
    { hasMultipleVersions: false, hasOutdatedAttempts: false },
  );

  state = apply(state, {
    type: "EDIT_FACT",
    factId: state.facts[0]!.id,
    text: "Automaticé despliegues con Terraform.",
  });
  assert.equal(
    summarizeAttemptFactVersions(state.attempts, state.factsVersion)
      .hasOutdatedAttempts,
    true,
  );

  state = fullCycle(state, "presentarse").state;
  assert.equal(
    summarizeAttemptFactVersions(state.attempts, state.factsVersion)
      .hasMultipleVersions,
    true,
  );
});

test("abandonar un ciclo a medias exige confirmación al empezar otra habilidad", () => {
  const start = apply(ownState(TECH_FACTS), {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  const revision = submit(start, "I work with Terraform.");
  const retry = apply(revision, { type: "START_RETRY" });
  const secondRevision = submit(retry, "I automate things.");
  const transfer = apply(secondRevision, { type: "START_TRANSFER" });
  const lastRevision = submit(transfer, "I built it.");

  // Sin borrador en el primer intento no hay nada que perder
  assert.equal(getUnfinishedCycleInfo(start), null);

  for (const pending of [
    revision,
    retry,
    secondRevision,
    transfer,
    lastRevision,
  ]) {
    for (const skill of SKILLS) {
      const refused = transitionGuestState(pending, {
        type: "SELECT_SKILL",
        skill,
      });
      assert.equal(refused.reason, "unfinished_cycle_exists");
      assert.equal(refused.state, pending);
      apply(pending, {
        type: "SELECT_SKILL",
        skill,
        abandonUnfinishedCycle: true,
      });
    }
  }

  const done = apply(lastRevision, { type: "COMPLETE_PRACTICE" });
  assert.equal(getUnfinishedCycleInfo(done), null);
  apply(done, { type: "SELECT_SKILL", skill: "explicar-proyecto" });
});

test("editar, descartar o reatribuir un hecho avisa antes de abandonar el ciclo", () => {
  const withTeam = ownState(TECH_FACTS, ["Migramos la plataforma de datos."]);
  const pending = submit(
    apply(withTeam, { type: "SELECT_SKILL", skill: "presentarse" }),
    "I work with Terraform.",
  );
  const [first] = pending.facts;
  const team = pending.facts.at(-1)!;
  const changes: GuestAction[] = [
    { type: "EDIT_FACT", factId: first!.id, text: "Uso Terraform a diario." },
    { type: "DISCARD_FACT", factId: first!.id },
    { type: "DECIDE_FACT_ATTRIBUTION", factId: team.id, decision: "yo" },
  ];
  for (const change of changes) {
    const refused = transitionGuestState(pending, change);
    assert.equal(refused.reason, "unfinished_cycle_exists", change.type);
    assert.equal(refused.state, pending);
    const accepted = apply(pending, {
      ...change,
      abandonUnfinishedCycle: true,
    } as GuestAction);
    assert.equal(accepted.step.kind, "hechos");
    assert.equal(accepted.attempts.length, 1);
  }

  const daniela = submit(
    apply(danielaState(), { type: "SELECT_SKILL", skill: "presentarse" }),
    "I am a developer.",
  );
  assert.equal(
    transitionGuestState(daniela, {
      type: "DECIDE_FACT_ATTRIBUTION",
      factId: "response-time",
      decision: "equipo",
    }).reason,
    "unfinished_cycle_exists",
  );
});

test("un turno que ya no es el actual no escribe ni envía sobre otra pregunta", () => {
  const first = apply(ownState(TECH_FACTS), {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  const second = apply(first, {
    type: "SELECT_SKILL",
    skill: "explicar-proyecto",
  });
  const staleTurn = activeStep(first).turnId;
  for (const action of [
    { type: "UPDATE_DRAFT", draft: "Old answer.", turnId: staleTurn },
    { type: "CHANGE_SUPPORT", level: "sin-pistas", turnId: staleTurn },
    { type: "SUBMIT_ATTEMPT", submissionId: staleTurn, turnId: staleTurn },
  ] as const) {
    assert.equal(
      transitionGuestState(second, action).reason,
      "stale_question",
      action.type,
    );
  }
});

test("datos con paso, pregunta, habilidad o referencias incoherentes son corruptos y no se borran", () => {
  const intento = apply(ownState(TECH_FACTS), {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  const revision = submit(intento, "I use Terraform.");
  const reintento = apply(revision, { type: "START_RETRY" });
  const done = fullCycle(ownState(TECH_FACTS), "presentarse").state;

  for (const good of [intento, revision, reintento, done]) {
    assert.equal(deserializeGuestState(serializeGuestState(good)).status, "ok");
  }

  // Las mutaciones rompen a propósito la forma tipada
  type Draft = ReturnType<typeof JSON.parse>;
  const broken: Array<(draft: Draft) => void> = [
    (s) => (s.step.skill = "explicar-proyecto"),
    (s) => (s.step.question.turnKind = "transferencia"),
    (s) => (s.step.question.sourceFactVersions[0].factId = "no-existe"),
    (s) => (s.step.question.template = { segments: "no" }),
  ];
  const cases: Array<[GuestPracticeState, (draft: Draft) => void]> = [
    ...broken.map(
      (mutate) => [intento, mutate] as [GuestPracticeState, typeof mutate],
    ),
    [revision, (s) => (s.step.fromTurn = "reintento")],
    [revision, (s) => (s.attempts = [])],
    [reintento, (s) => (s.step.cycleAttemptIds = ["no-existe"])],
    [done, (s) => (s.step.completedSkill = "explicar-proyecto")],
    [done, (s) => (s.nextReviews.presentarse.skill = "explicar-proyecto")],
  ];

  for (const [good, mutate] of cases) {
    const draft = structuredClone(good);
    mutate(draft);
    const raw = JSON.stringify({
      schemaVersion: GUEST_SCHEMA_VERSION,
      state: draft,
    });
    assert.equal(deserializeGuestState(raw).status, "corrupt", String(mutate));

    const storage = memoryStorage();
    storage.setItem(GUEST_STORAGE_KEY, raw);
    assert.equal(readGuestStoreMemory(storage).recoveryNotice, "corrupt");
    assert.equal(storage.getItem(GUEST_STORAGE_KEY), raw);
  }
});

test("los datos guardados antes de las plantillas siguen cargando", () => {
  const draft: ReturnType<typeof JSON.parse> = structuredClone(
    apply(ownState(TECH_FACTS), {
      type: "SELECT_SKILL",
      skill: "presentarse",
    }),
  );
  for (const fact of draft.facts) {
    delete fact.origin;
  }
  delete draft.step.question.template;
  delete draft.step.question.technicalKeywords;
  draft.step.question.keywordsEn = [];
  assert.equal(
    deserializeGuestState(
      JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state: draft }),
    ).status,
    "ok",
  );
});

// ---------- Issue #33 ----------

const CV_PAGE =
  "Experiencia\nConstruí la API de facturación en Node.js.\nAñadí índices en PostgreSQL para consultas lentas.";

function cvStateWithEditedText(): GuestPracticeState {
  return apply(
    createEmptyGuestState(),
    {
      type: "LOAD_CV_PREPARATION",
      fileName: "cv.pdf",
      pages: [{ pageNumber: 1, text: CV_PAGE }],
    },
    {
      type: "UPDATE_CV_PAGE_TEXT",
      pageNumber: 1,
      text: `${CV_PAGE}\nAutomaticé despliegues con Terraform.`,
    },
  );
}

test("#33 una colaboración añadida a mano se atribuye con el texto editado y sobrevive a regenerar", () => {
  let state = apply(cvStateWithEditedText(), {
    type: "ADD_CUSTOM_FACT",
    text: "Colaboré en la migración de la plataforma de datos.",
    confirmImmediately: true,
  });
  const manual = state.facts.at(-1)!;
  const fromCv = state.facts[0]!;

  assert.equal(
    transitionGuestState(state, { type: "CONFIRM_FACT", factId: fromCv.id })
      .reason,
    "cv_text_changed",
  );
  state = apply(state, {
    type: "DECIDE_FACT_ATTRIBUTION",
    factId: manual.id,
    decision: "equipo",
  });

  state = apply(state, {
    type: "PROPOSE_FACTS_FROM_CV",
    confirmReplaceWork: true,
  });
  const kept = state.facts.find((fact) => fact.id === manual.id);
  assert.equal(kept?.status, "confirmado");
  assert.equal(kept?.attribution, "equipo");
  assert.ok(state.facts.some((fact) => fact.text.includes("Terraform")));
  assert.equal(
    new Set(state.facts.map((fact) => fact.id)).size,
    state.facts.length,
  );
});

test("#33 cambiar el texto de un hecho atribuido vuelve a pedir quién lo hizo", () => {
  let state = ownState([], ["Migramos la plataforma de datos."]);
  const [fact] = state.facts;
  state = apply(state, {
    type: "EDIT_FACT",
    factId: fact!.id,
    text: "Realicé por mi cuenta la migración de la plataforma de datos.",
  });
  assert.equal(state.facts[0]!.status, "pendiente");
  assert.equal(state.facts[0]!.attribution, "pendiente");
  assert.equal(
    transitionGuestState(state, { type: "CONFIRM_FACT", factId: fact!.id })
      .reason,
    "fact_requires_attribution",
  );
});

function queuedLocks(): WebLocksLike {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
      const run = tail.then(callback);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}

function addFact(text: string): GuestAction {
  return { type: "ADD_CUSTOM_FACT", text, confirmImmediately: true };
}

for (const [label, locks] of [
  ["Web Locks", queuedLocks()],
  ["respaldo sin Web Locks", null],
] as const) {
  test(`#33 dos pestañas a la vez no se sobrescriben (${label})`, async () => {
    const storage = memoryStorage();
    const tabA = readGuestStoreMemory(storage);
    const tabB = readGuestStoreMemory(storage);
    await Promise.all([
      executeAtomicGuestTransition(
        storage,
        tabA,
        addFact("Construí la API de pagos en Node.js."),
        { locks, ownerId: "a" },
      ),
      executeAtomicGuestTransition(
        storage,
        tabB,
        addFact("Automaticé despliegues con Terraform."),
        { locks, ownerId: "b" },
      ),
    ]);
    assert.equal(readGuestStoreMemory(storage).state.facts.length, 2);
  });
}

test("#33 una pestaña que aún no ve la última escritura espera antes de guardar", async () => {
  // Como en Chrome: cada pestaña lee su copia, que llega con retraso a las demás
  const replicas = [new Map<string, string>(), new Map<string, string>()];
  const replica = (own: number): StorageLike => {
    const publish = (apply: (copy: Map<string, string>) => void) => {
      apply(replicas[own]!);
      setTimeout(() => apply(replicas[1 - own]!), 20);
    };
    return {
      get length() {
        return replicas[own]!.size;
      },
      key: (index: number) => [...replicas[own]!.keys()][index] ?? null,
      getItem: (key) => replicas[own]!.get(key) ?? null,
      setItem: (key, value) => publish((copy) => void copy.set(key, value)),
      removeItem: (key) => publish((copy) => void copy.delete(key)),
    };
  };
  let stamp: string | undefined;
  const fence = {
    read: async () => stamp,
    write: async (next: string) => void (stamp = next),
  };
  const locks = queuedLocks();
  const tabA = replica(0);
  const tabB = replica(1);

  await Promise.all(
    [
      [tabA, "Construí la API de pagos en Node.js."] as const,
      [tabB, "Automaticé despliegues con Terraform."] as const,
    ].map(([tab, text]) =>
      executeAtomicGuestTransition(
        tab,
        readGuestStoreMemory(tab),
        addFact(text),
        { locks, fence },
      ),
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 60));
  for (const tab of [tabA, tabB]) {
    assert.equal(readGuestStoreMemory(tab).state.facts.length, 2);
  }
});

test("#33 una escritura entre la verificación y el guardado se respeta y se reaplica encima", async () => {
  const storage = memoryStorage();
  let intruded = false;
  const outcome = await executeAtomicGuestTransition(
    storage,
    readGuestStoreMemory(storage),
    addFact("Construí la API de pagos en Node.js."),
    {
      locks: queuedLocks(),
      beforeWrite: () => {
        if (!intruded) {
          intruded = true;
          storage.setItem(
            GUEST_STORAGE_KEY,
            serializeGuestState(
              ownState(["Automaticé despliegues con Terraform."]),
            ),
          );
        }
      },
    },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(readGuestStoreMemory(storage).state.facts.length, 2);
});

test("si no se puede guardar, el avance sigue en memoria", async () => {
  const backing = memoryStorage();
  const storage: StorageLike = {
    ...backing,
    setItem: (key, value) => {
      if (key === GUEST_STORAGE_KEY) {
        throw new Error("QuotaExceededError");
      }
      backing.setItem(key, value);
    },
  };
  let memory = readGuestStoreMemory(storage);
  for (const text of [
    "Construí la API de pagos en Node.js.",
    "Automaticé despliegues con Terraform.",
  ]) {
    const outcome = await executeAtomicGuestTransition(
      storage,
      memory,
      addFact(text),
      { locks: queuedLocks() },
    );
    assert.equal(outcome.storageUnavailable, true);
    memory = outcome;
  }
  assert.equal(memory.state.facts.length, 2);
});

test("#33 una frase con una dirección web conserva su parte útil o se puede recuperar", () => {
  const useful = proposeFactsFromCvPagesWithMeta(
    [
      {
        pageNumber: 1,
        text: "Experiencia\nPubliqué el paquete de validación en npmjs.com/package/ejemplo",
      },
    ],
    "cv.pdf",
  );
  assert.deepEqual(
    useful.facts.map((fact) => fact.text),
    ["Publiqué el paquete de validación"],
  );
  assert.ok(useful.omittedContacts.some((o) => o.text.includes("npmjs.com")));

  const linkOnly = proposeFactsFromCvPagesWithMeta(
    [
      {
        pageNumber: 1,
        text: "Experiencia\nVisita mi portafolio en github.com/ejemplo",
      },
    ],
    "cv.pdf",
  );
  assert.deepEqual(linkOnly.facts, []);
  assert.equal(linkOnly.omittedContacts.length, 1);
});

test("un intento guarda modalidad escrita y el tutor de ejemplo sigue identificado", () => {
  const { state } = fullCycle(ownState(TECH_FACTS), "explicar-proyecto");
  for (const attempt of state.attempts as readonly PracticeAttempt[]) {
    assert.equal(attempt.modality, "escrito");
    assert.equal(attempt.review.tutorMode, "simulated");
    assert.deepEqual(attempt.review.communicatedIdeas, []);
  }
});
