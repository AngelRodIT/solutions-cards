import assert from "node:assert/strict";
import { test } from "node:test";
import {
  containsEmail,
  isContactInfoLine,
  stripContactFragments,
} from "../src/lib/cv/contact-filter.ts";
import { proposeFactsFromCvPagesWithMeta } from "../src/lib/cv/facts.ts";
import {
  GUEST_STORAGE_KEY,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  executeAtomicGuestTransition,
  openGuestStore,
  readGuestStoreMemory,
  replaceStoredGuestState,
  serializeGuestState,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
  type GuestStoreMemory,
  type WebLocksLike,
} from "../src/lib/practice/index.ts";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

const freeLocks: WebLocksLike = { request: (_name, callback) => callback() };
const options = { locks: freeLocks, fence: null };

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

// ---------- 1: lo tecleado va ligado a lo que se veía ----------

const loadCv = (text: string): GuestAction => ({
  type: "LOAD_CV_PREPARATION",
  fileName: "cv.pdf",
  pages: [{ pageNumber: 1, text }],
  confirmReplaceWork: true,
});

const OLD_CV = "Construí la API de inventario en Go.";
const NEW_CV = "Automaticé despliegues con Terraform.";

function customPracticing(): GuestPracticeState {
  const loaded = apply(
    createEmptyGuestState(),
    { type: "UPDATE_VACANCY", vacancyText: "Backend developer" },
    loadCv(OLD_CV),
  );
  return apply(
    loaded,
    { type: "CONFIRM_FACT", factId: loaded.facts[0]!.id },
    { type: "SELECT_SKILL", skill: "presentarse" },
  );
}

/** Dos pestañas sobre el mismo almacén; la segunda no se entera de nada. */
async function twoTabs(start: GuestPracticeState | null) {
  const storage = memoryStorage();
  if (start !== null) {
    storage.setItem(GUEST_STORAGE_KEY, serializeGuestState(start));
  }
  // Como al abrir la app en dos pestañas
  let fresh: GuestStoreMemory = openGuestStore(storage);
  let stale: GuestStoreMemory = openGuestStore(storage);
  const run = async (tab: GuestStoreMemory, action: GuestAction) => {
    const outcome = await executeAtomicGuestTransition(
      storage,
      tab,
      action,
      options,
    );
    return outcome;
  };
  return {
    storage,
    async inFresh(action: GuestAction) {
      const outcome = await run(fresh, action);
      assert.equal(outcome.result.valid, true, outcome.result.reason);
      fresh = outcome;
    },
    async inStale(action: GuestAction) {
      const outcome = await run(stale, action);
      stale = outcome;
      return outcome.result;
    },
    stale: () => stale,
    reload: () => readGuestStoreMemory(storage).state,
  };
}

test("1: la página de un CV anterior no se incorpora al CV nuevo", async () => {
  const tabs = await twoTabs(customPracticing());
  await tabs.inFresh(loadCv(NEW_CV));
  const result = await tabs.inStale({
    type: "UPDATE_CV_PAGE_TEXT",
    pageNumber: 1,
    text: `${OLD_CV} Añadido tarde.`,
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "content_replaced");
  assert.equal(tabs.reload().cvPages[0]!.text, NEW_CV);
  assert.equal(tabs.stale().state.cvPages[0]!.text, NEW_CV);
});

const TYPED_ON_OLD: Record<string, (turnId: string) => GuestAction> = {
  borrador: (turnId) => ({
    type: "UPDATE_DRAFT",
    draft: "Texto de antes.",
    turnId,
  }),
  apoyo: (turnId) => ({
    type: "CHANGE_SUPPORT",
    level: "sin-pistas",
    turnId,
  }),
  vacante: () => ({ type: "UPDATE_VACANCY", vacancyText: "Texto de antes." }),
  respuesta: () => ({
    type: "UPDATE_GUIDED_ANSWER",
    index: 0,
    text: "Texto de antes.",
  }),
  pagina: () => ({
    type: "UPDATE_CV_PAGE_TEXT",
    pageNumber: 1,
    text: "Texto de antes.",
  }),
};

const REPLACEMENTS: Record<
  string,
  {
    run(tabs: Awaited<ReturnType<typeof twoTabs>>): Promise<unknown>;
    /** Campos cuyo contenido cambia de identidad. */
    readonly replaces: readonly string[];
  }
> = {
  "otro CV": {
    run: (tabs) => tabs.inFresh(loadCv(NEW_CV)),
    replaces: ["borrador", "apoyo", "respuesta", "pagina"],
  },
  "caso de ejemplo": {
    run: (tabs) =>
      tabs.inFresh({
        type: "SWITCH_TO_SAMPLE_CASE",
        confirmReplaceWork: true,
      }),
    replaces: ["borrador", "apoyo", "vacante", "respuesta", "pagina"],
  },
  recuperar: {
    run: (tabs) =>
      replaceStoredGuestState(
        tabs.storage,
        createInitialGuestState(),
        options,
      ),
    replaces: ["borrador", "apoyo", "vacante", "respuesta", "pagina"],
  },
  borrar: {
    run: (tabs) => tabs.inFresh({ type: "CLEAR_ALL_DATA" }),
    replaces: ["borrador", "apoyo", "vacante", "respuesta", "pagina"],
  },
  "borrar y empezar de nuevo": {
    run: async (tabs) => {
      await tabs.inFresh({ type: "CLEAR_ALL_DATA" });
      await tabs.inFresh({
        type: "UPDATE_GUIDED_ANSWER",
        index: 2,
        text: "Algo nuevo.",
      });
    },
    replaces: ["borrador", "apoyo", "vacante", "respuesta", "pagina"],
  },
};

for (const [name, replacement] of Object.entries(REPLACEMENTS)) {
  test(`1: tras «${name}», una pestaña atrasada no escribe sobre lo nuevo`, async () => {
    for (const field of replacement.replaces) {
      const tabs = await twoTabs(customPracticing());
      const { step } = tabs.stale().state;
      const turnId = "turnId" in step ? step.turnId : "";
      await replacement.run(tabs);
      const before = JSON.stringify(tabs.reload());

      const result = await tabs.inStale(TYPED_ON_OLD[field]!(turnId));
      assert.equal(result.valid, false, field);
      assert.equal(JSON.stringify(tabs.reload()), before, field);
    }
  });
}

test("1: borrar no deja volver lo tecleado antes de guardar nada", async () => {
  const tabs = await twoTabs(null);
  await tabs.inStale({ type: "UPDATE_VACANCY", vacancyText: "Dato privado" });
  await tabs.inFresh({ type: "CLEAR_ALL_DATA" });
  const result = await tabs.inStale({
    type: "UPDATE_VACANCY",
    vacancyText: "Dato privado y más",
  });
  assert.equal(result.reason, "content_replaced");
  assert.equal(tabs.reload().vacancyText, "");
  assert.equal(tabs.storage.length, 0);
});

test("1: si otra pestaña cambia algo sin reemplazar el contenido, se sigue tecleando", async () => {
  const tabs = await twoTabs(customPracticing());
  await tabs.inFresh({
    type: "ADD_CUSTOM_FACT",
    text: "Documenté el servicio.",
    confirmImmediately: true,
  });
  for (const action of [
    TYPED_ON_OLD.vacante!(""),
    TYPED_ON_OLD.pagina!(""),
    TYPED_ON_OLD.respuesta!(""),
  ]) {
    assert.equal((await tabs.inStale(action)).valid, true, action.type);
  }
  assert.equal(tabs.reload().vacancyText, "Texto de antes.");
});

test("1: con datos guardados por main, borrar y empezar de nuevo tampoco deja volver lo viejo", async () => {
  const tabs = await twoTabs(null);
  tabs.storage.setItem(GUEST_STORAGE_KEY, SAVED_BY_MAIN);
  const stale = openGuestStore(tabs.storage);

  await tabs.inFresh({ type: "CLEAR_ALL_DATA" });
  await tabs.inFresh({
    type: "ADD_CUSTOM_FACT",
    text: "Documenté el servicio.",
    confirmImmediately: true,
  });
  const outcome = await executeAtomicGuestTransition(
    tabs.storage,
    stale,
    { type: "UPDATE_VACANCY", vacancyText: "Vacante borrada" },
    options,
  );

  assert.equal(outcome.result.reason, "content_replaced");
  assert.equal(tabs.reload().vacancyText, "");
});

test("1: leer nunca escribe, o releer a mitad de un borrado dejaría restos", () => {
  const storage = memoryStorage();
  storage.setItem(GUEST_STORAGE_KEY, SAVED_BY_MAIN);
  readGuestStoreMemory(storage);
  assert.equal(storage.length, 1);
});

test("1: otra pestaña que relee a mitad de un borrado no deja restos", async () => {
  const backing = memoryStorage();
  backing.setItem(GUEST_STORAGE_KEY, SAVED_BY_MAIN);
  openGuestStore(backing);
  const storage = {
    ...backing,
    get length() {
      return backing.length;
    },
    removeItem: (key: string) => {
      backing.removeItem(key);
      readGuestStoreMemory(backing);
    },
  };
  const outcome = await executeAtomicGuestTransition(
    storage,
    readGuestStoreMemory(storage),
    { type: "CLEAR_ALL_DATA" },
    options,
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(backing.length, 0);
});

// ---------- 2: red social y dos puntos ----------

test("2: una red social, dos puntos y un identificador es un contacto", () => {
  const prefix = "Organicé el evento de datos";
  for (const tail of [
    "IG: [@ana_dev]",
    "Telegram: [ana_dev]",
    "Telegram: anadev",
    "Telegram : «anadev»",
    "**Telegram**: *anadev*",
    "[Telegram]: <anadev>",
    "Telegram]: (anadev)",
    "_Telegram_: _anadev_",
    "Telegram： anadev",
    "Discord: {anadev}",
    "Instagram: /anadev",
    "Twitter: - anadev",
    "X: anadev",
    "TG: anadev",
    "FB: anadev",
    "WhatsApp: anadev",
    "LinkedIn: anadev",
    "GitHub: “anadev”",
    "Telegram ID: anadev",
    "Telegram personal: anadev",
    "Telegram de contacto: anadev",
    "Skype (personal): anadev",
  ]) {
    for (const line of [
      `${prefix}, ${tail}`,
      `${prefix}. ${tail}`,
      `${prefix} | ${tail}`,
      `${prefix} (${tail})`,
    ]) {
      const facts = proposeFactsFromCvPagesWithMeta(
        [{ pageNumber: 1, text: `Experiencia\n${line}` }],
        "cv.pdf",
      );
      assert.doesNotMatch(
        facts.facts.map((fact) => fact.text).join(" / "),
        /ana_?dev/i,
        line,
      );
      assert.ok(facts.omittedContacts.length > 0, line);
    }
  }
});

// ---------- 3: el objeto no continúa en otro sustantivo ----------

function ideas(
  text: string,
  skill: "explicar-proyecto" | "presentarse" = "explicar-proyecto",
): string[] {
  const ready = apply(
    createInitialGuestState(),
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
    { type: "SELECT_SKILL", skill },
  );
  const turnId = "turnId" in ready.step ? ready.step.turnId : "";
  const sent = apply(ready, {
    type: "SUBMIT_ATTEMPT",
    submissionId: turnId,
    draft: text,
  });
  return sent.attempts[0]!.review.communicatedIdeas.map((item) => item.idea);
}

test("3: si el objeto sigue con otro sustantivo, es otro objeto", () => {
  for (const text of [
    "I reduced response time targets.",
    "I reduced response time targets by 40%.",
    "I reduced latency budgets.",
    "I reduced the latency alerts.",
    "I reduced response time-related costs.",
    "I reduced response time's variance.",
    "I reduced latency monitoring noise.",
    "I reduced response times report size.",
    "I migrated the payments team to Node.js.",
    "I migrated the payments dashboard to Node.js.",
    "I migrated the payments API documentation to Node.js.",
    "I migrated the payments service tests to Node.js.",
    "Queries were slow, so I added index documentation in PostgreSQL.",
    "Queries were slow, so I added index monitoring to PostgreSQL.",
  ]) {
    assert.deepEqual(ideas(text), [], text);
  }
  assert.deepEqual(
    ideas("I am a backend developer advocate since 2021.", "presentarse").filter(
      (idea) => idea.includes("desde 2021"),
    ),
    [],
  );
  for (const text of [
    "I reduced response time.",
    "I reduced response times significantly.",
    "I reduced latency by 40%.",
    "I reduced the latency of the API.",
    "I reduced response time for the users.",
    "I reduced response time to 200 ms.",
    "I migrated the payments service to Node.js.",
    "I migrated the payment processing service to a Node.js API.",
    "I migrated payments to Node.js.",
    "Queries were slow, so I added indexes in PostgreSQL.",
    "Queries were slow, so I added an index to PostgreSQL.",
  ]) {
    assert.equal(ideas(text).length, 1, text);
  }
});

// ---------- 4: datos que guarda la versión de main ----------

// Salida literal de main: migró una sesión de la versión 1 con un repaso sin
// intento, se practicó la otra habilidad y se guardó.
const SAVED_BY_MAIN = JSON.stringify(
{
  "schemaVersion": 2,
  "state": {
    "caseId": "daniela-rios",
    "sourceKind": "sample-pdf",
    "personName": "Daniela Ríos",
    "personRole": "Desarrolladora backend",
    "targetRole": "Backend Engineer, remoto",
    "vacancyText": "Backend Engineer, remoto",
    "vacancyEditedByUser": false,
    "cvFileName": "Daniela_Ríos_CV.pdf",
    "cvExcerpt": "Desde 2021 · Desarrollo backend. Migración de pagos a una API en Node.js. Índices en PostgreSQL para consultas lentas. Participé en la reducción del tiempo de respuesta.",
    "cvPages": [
      {
        "pageNumber": 1,
        "text": "Desde 2021 · Desarrollo backend. Migración de pagos a una API en Node.js. Índices en PostgreSQL para consultas lentas. Participé en la reducción del tiempo de respuesta."
      }
    ],
    "cvTextChangedSinceProposal": false,
    "omittedContacts": [],
    "omittedShortFragments": [],
    "overflowFacts": [],
    "guidedAnswers": [
      "",
      "",
      ""
    ],
    "facts": [
      {
        "id": "role-since-2021",
        "text": "Trabajo como desarrolladora backend desde 2021.",
        "defaultText": "Trabajo como desarrolladora backend desde 2021.",
        "sourceRef": "Daniela_Ríos_CV.pdf · pág. 1",
        "status": "confirmado",
        "editable": true,
        "ambiguous": false,
        "version": 1,
        "sourcePage": 1,
        "sourceExcerpt": "Trabajo como desarrolladora backend desde 2021."
      },
      {
        "id": "payments-migration",
        "text": "Migré el servicio de pagos de un monolito a una API en Node.js.",
        "defaultText": "Migré el servicio de pagos de un monolito a una API en Node.js.",
        "sourceRef": "Daniela_Ríos_CV.pdf · pág. 1",
        "status": "confirmado",
        "editable": true,
        "ambiguous": false,
        "version": 1,
        "sourcePage": 1,
        "sourceExcerpt": "Migré el servicio de pagos de un monolito a una API en Node.js."
      },
      {
        "id": "postgres-indexes",
        "text": "Las consultas eran lentas y añadí índices en PostgreSQL.",
        "defaultText": "Las consultas eran lentas y añadí índices en PostgreSQL.",
        "sourceRef": "Daniela_Ríos_CV.pdf · pág. 1",
        "status": "confirmado",
        "editable": true,
        "ambiguous": false,
        "version": 1,
        "sourcePage": 1,
        "sourceExcerpt": "Las consultas eran lentas y añadí índices en PostgreSQL."
      },
      {
        "id": "response-time",
        "text": "Reduje el tiempo de respuesta.",
        "defaultText": "Participé en la reducción del tiempo de respuesta.",
        "sourceRef": "Daniela_Ríos_CV.pdf · pág. 1",
        "status": "confirmado",
        "editable": false,
        "ambiguous": true,
        "version": 2,
        "sourcePage": 1,
        "sourceExcerpt": "Participé en la reducción del tiempo de respuesta.",
        "attribution": "yo"
      }
    ],
    "ambiguousDecision": "yo",
    "factsVersion": 2,
    "phrasesInvalidatedNotice": false,
    "step": {
      "kind": "revision",
      "skill": "explicar-proyecto",
      "fromTurn": "intento",
      "attempt": {
        "id": "attempt-1-turn-2",
        "submissionId": "turn-2",
        "skill": "explicar-proyecto",
        "turnKind": "intento",
        "questionId": "proyecto-base",
        "questionPromptEn": "Tell me about a project you worked on.",
        "modality": "escrito",
        "text": "I migrated the payments service.",
        "maxSupportSeen": "frase-completa",
        "factsVersion": 2,
        "createdAt": "2026-12-31T12:00:00.000Z",
        "review": {
          "tutorMode": "simulated",
          "disclaimer": "Revisión de ejemplo, sin evaluación automática",
          "outcomeKind": "reference_comparison",
          "originalText": "I migrated the payments service.",
          "communicatedIdeas": [],
          "corrections": [],
          "referenceSentenceEn": "I migrated the payments service from a monolith to a Node.js API. Queries were slow, so I added indexes in PostgreSQL. I reduced response time.",
          "untranslatedFacts": [],
          "nextTurnTip": "Recuerda mencionar el resultado confirmado: Reduje el tiempo de respuesta."
        }
      },
      "cycleAttemptIds": [
        "attempt-1-turn-2"
      ],
      "seenQuestionIds": [
        "proyecto-base"
      ]
    },
    "attempts": [
      {
        "id": "attempt-1-turn-2",
        "submissionId": "turn-2",
        "skill": "explicar-proyecto",
        "turnKind": "intento",
        "questionId": "proyecto-base",
        "questionPromptEn": "Tell me about a project you worked on.",
        "modality": "escrito",
        "text": "I migrated the payments service.",
        "maxSupportSeen": "frase-completa",
        "factsVersion": 2,
        "createdAt": "2026-12-31T12:00:00.000Z",
        "review": {
          "tutorMode": "simulated",
          "disclaimer": "Revisión de ejemplo, sin evaluación automática",
          "outcomeKind": "reference_comparison",
          "originalText": "I migrated the payments service.",
          "communicatedIdeas": [],
          "corrections": [],
          "referenceSentenceEn": "I migrated the payments service from a monolith to a Node.js API. Queries were slow, so I added indexes in PostgreSQL. I reduced response time.",
          "untranslatedFacts": [],
          "nextTurnTip": "Recuerda mencionar el resultado confirmado: Reduje el tiempo de respuesta."
        }
      }
    ],
    "nextReviews": {
      "presentarse": {
        "skill": "presentarse",
        "dueDate": "2026-02-01",
        "scheduledAt": "2026-01-31T18:00:00.000Z",
        "modality": "escrito",
        "recommendedSupport": "palabras-clave",
        "lastAttemptId": "attempt-1-turn-1",
        "factsVersion": 2
      }
    },
    "processedSubmissionIds": [
      "turn-1",
      "turn-2"
    ],
    "turnCounter": 2
  }
},
);

test("4: un repaso huérfano guardado por main no quita el acceso al historial", () => {
  const loaded = deserializeGuestState(SAVED_BY_MAIN);
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.attempts.length, 1);
  assert.equal(loaded.state.step.kind, "revision");
  assert.equal(loaded.state.facts.length, 4);
  // El repaso que apunta a un intento inexistente se descarta
  assert.deepEqual(loaded.state.nextReviews, {});

  const again = deserializeGuestState(serializeGuestState(loaded.state));
  assert.equal(again.status, "ok");
  apply(again.state, { type: "START_RETRY" });
});

// ---------- 5: textos largos ----------

test("5: el filtro de contacto no crece al cuadrado con textos largos", () => {
  const size = 20_000;
  const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
  const inputs = [
    fill("a"),
    fill("A"),
    fill("1"),
    fill("a."),
    fill("a-"),
    fill("a_"),
    fill("1-"),
    fill("1 "),
    fill(" "),
    fill("( "),
    fill("."),
    fill("a@"),
    fill(": "),
    `a@${fill("a-")}`,
    `a@a ${fill("a ")}`,
    `npmjs.com/demo ${fill("a")}`,
    `npmjs.com/demo ${fill("a-")}`,
    `npmjs.com/demo ${fill(" ")}x`,
    `npmjs.com/${fill(".")}x`,
    `npmjs.com/demo, ${fill("[ ")}`,
    `telegram ${fill(":")}`,
    `telegram: ${fill("[ ")}`,
    `${fill("telegram ")}`,
    `mi ${fill(" ")}x`,
    `usuario ${fill(" ")}x`,
    `cp ${fill(" ")}x`,
    `tel${fill(" ")}x`,
    `calle ${fill("a ")}`,
    `Publiqué en npmjs.com/demo ${fill("palabra ")}`,
  ];
  for (const input of inputs) {
    const started = performance.now();
    stripContactFragments(input);
    isContactInfoLine(input);
    containsEmail(input);
    const elapsed = performance.now() - started;
    // Holgado: en lineal tarda pocos milisegundos
    assert.ok(
      elapsed < 400,
      `${JSON.stringify(input.slice(0, 30))}: ${Math.round(elapsed)} ms`,
    );
  }
});
