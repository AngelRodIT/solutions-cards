import assert from "node:assert/strict";
import { test } from "node:test";
import { proposeFactsFromCvPagesWithMeta } from "../src/lib/cv/facts.ts";
import { MAX_CV_PAGES } from "../src/lib/cv/limits.ts";
import {
  GUEST_SCHEMA_VERSION,
  GUEST_STORAGE_KEY,
  createEmptyGuestState,
  createInitialGuestState,
  deserializeGuestState,
  executeAtomicGuestTransition,
  readGuestStoreMemory,
  replaceStoredGuestState,
  serializeGuestState,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
  type GuestStoreMemory,
  type StorageLike,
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
    dump: () => [...store.entries()],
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

function storedWith(state: GuestPracticeState) {
  const storage = memoryStorage();
  storage.setItem(GUEST_STORAGE_KEY, serializeGuestState(state));
  return storage;
}

// ---------- 1: usuarios ----------

function factsFrom(line: string) {
  return proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: `Experiencia\n${line}` }],
    "cv.pdf",
  );
}

test("1: un usuario no se conserva sea cual sea el signo o la red", () => {
  const URL_LINE = "Publiqué el paquete de validación en npmjs.com/demo";
  const tails = [
    "Telegram [@ana_dev]",
    "Telegram <@ana_dev>",
    "Telegram «@ana_dev»",
    'Telegram "@ana_dev"',
    "Telegram *@ana_dev*",
    "Telegram/@ana_dev",
    "Telegram -@ana_dev",
    "Telegram=@ana_dev",
    "Telegram {@ana_dev}",
    "Telegram ＠ana_dev",
    "Telegram @ ana_dev",
    "ana_dev (arroba) Telegram",
    "Telegram [ana_dev]",
    "Telegram: ana_dev",
    "Discord ana#1234",
    "Skype ana.perez",
    "Instagram — ana.dev",
    "Twitter ana_dev",
    "Telegram: anadev",
    "Telegram [anadev]",
    "Discord — anadev",
    "t.me/ana_dev",
    "TG ana_dev",
    "ana_dev en Telegram",
    "ana#1234 (Discord)",
    "GitHub ana_dev",
    "GitHub: anadev",
    "LinkedIn /in/ana-dev",
    "WeChat ID: anadev",
    "mi Telegram es anadev",
    "discord.gg/ana_dev",
    "usuario [ana_dev]",
    "nick - ana2026",
  ];
  for (const tail of tails) {
    for (const line of [
      `${URL_LINE}, ${tail}`,
      `${URL_LINE}. ${tail}`,
      `${URL_LINE} | ${tail}`,
      `${URL_LINE} (${tail})`,
    ]) {
      const { facts } = factsFrom(line);
      assert.doesNotMatch(
        facts.map((fact) => fact.text).join(" / "),
        /ana[_#. -]?(?:dev|perez|1234|2026)/i,
        line,
      );
    }
  }

  // Con una arroba dudosa se omite la línea entera y se puede recuperar
  const doubtful = `${URL_LINE}, Telegram [@ana_dev]`;
  assert.deepEqual(factsFrom(doubtful).facts, []);
  assert.deepEqual(
    factsFrom(doubtful).omittedContacts.map((item) => item.text),
    [doubtful],
  );

  // Sin dirección web, basta una palabra de contacto junto a la arroba
  for (const line of [
    "Escríbeme por Telegram [@ana_dev]",
    "Mantengo la comunidad, contacto «@ana_dev»",
    "Organicé el evento de datos, WhatsApp @ana",
    "Organicé el evento de datos, Telegram: ana_dev",
  ]) {
    assert.doesNotMatch(
      factsFrom(line)
        .facts.map((fact) => fact.text)
        .join(" / "),
      /ana/i,
      line,
    );
  }

  assert.equal(
    factsFrom(
      "Automaticé los despliegues con GitHub Actions, ver npmjs.com/demo",
    ).facts.length,
    1,
  );

  // Lo que no es un usuario ni un contacto se conserva
  assert.equal(
    factsFrom("Publiqué la librería @acme/formularios para React").facts.length,
    1,
  );
  assert.deepEqual(
    factsFrom(
      "Desarrollé la API de inventario. Correo: ana@ejemplo.com",
    ).facts.map((fact) => fact.text),
    ["Desarrollé la API de inventario."],
  );
});

// ---------- 2: cada clave tecleada contra cada acción ----------

const CV_LINES = Array.from(
  { length: 28 },
  (_, index) => `Desarrollé el módulo número ${index + 1} de inventario.`,
).join("\n");

function customBase(): GuestPracticeState {
  const state = apply(
    createEmptyGuestState(),
    {
      type: "LOAD_CV_PREPARATION",
      fileName: "cv.pdf",
      pages: [{ pageNumber: 1, text: CV_LINES }],
    },
    { type: "UPDATE_VACANCY", vacancyText: "Backend developer" },
    { type: "UPDATE_GUIDED_ANSWER", index: 0, text: "Trabajo en backend." },
  );
  const [a, b, c] = state.facts;
  return apply(
    state,
    { type: "CONFIRM_FACT", factId: a!.id },
    { type: "CONFIRM_FACT", factId: b!.id },
    { type: "DISCARD_FACT", factId: c!.id },
    {
      type: "ADD_CUSTOM_FACT",
      text: "Migramos la plataforma de datos.",
      confirmImmediately: true,
    },
  );
}

function submitted(state: GuestPracticeState): GuestPracticeState {
  assert.ok("turnId" in state.step);
  const turnId = "turnId" in state.step ? state.step.turnId : "";
  return apply(
    state,
    { type: "UPDATE_DRAFT", draft: "I built it.", turnId },
    { type: "SUBMIT_ATTEMPT", submissionId: turnId, turnId },
  );
}

interface Scenario {
  readonly name: string;
  readonly base: () => GuestPracticeState;
  readonly action: (state: GuestPracticeState) => GuestAction | "replace";
  /** Campos que la acción reemplaza: lo tecleado a la vez no vuelve a verse. */
  readonly replaces: readonly string[];
}

const practicing = () =>
  apply(customBase(), { type: "SELECT_SKILL", skill: "presentarse" });
const reviewing = () => submitted(practicing());
const retrying = () => apply(reviewing(), { type: "START_RETRY" });
const transferring = () =>
  apply(submitted(retrying()), { type: "START_TRANSFER" });
const finishing = () => submitted(transferring());

const flags = {
  discardActiveDraft: true,
  abandonUnfinishedCycle: true,
} as const;
const pick = (state: GuestPracticeState, status: string) =>
  state.facts.find((fact) => fact.status === status)!;

const SCENARIOS: readonly Scenario[] = [
  {
    name: "añadir hecho",
    base: practicing,
    action: () => ({
      type: "ADD_CUSTOM_FACT",
      text: "Documenté el servicio.",
      confirmImmediately: true,
    }),
    replaces: [],
  },
  {
    name: "confirmar",
    base: practicing,
    action: (s) => ({ type: "CONFIRM_FACT", factId: pick(s, "pendiente").id }),
    replaces: [],
  },
  {
    name: "descartar",
    base: practicing,
    action: (s) => ({
      type: "DISCARD_FACT",
      factId: pick(s, "confirmado").id,
      ...flags,
    }),
    replaces: [],
  },
  {
    name: "restaurar",
    base: practicing,
    action: (s) => ({
      type: "RESTORE_FACT",
      factId: pick(s, "descartado").id,
    }),
    replaces: [],
  },
  {
    name: "editar",
    base: practicing,
    action: (s) => ({
      type: "EDIT_FACT",
      factId: pick(s, "confirmado").id,
      text: "Rediseñé el módulo de inventario.",
      ...flags,
    }),
    replaces: [],
  },
  {
    name: "atribuir",
    base: practicing,
    action: (s) => ({
      type: "DECIDE_FACT_ATTRIBUTION",
      factId: s.facts.find((fact) => fact.ambiguous)!.id,
      decision: "equipo",
      ...flags,
    }),
    replaces: [],
  },
  {
    name: "promover excedente",
    base: practicing,
    action: (s) => ({
      type: "PROMOTE_OVERFLOW_FACT",
      factId: s.overflowFacts[0]!.id,
    }),
    replaces: [],
  },
  {
    name: "promover todos",
    base: practicing,
    action: () => ({ type: "PROMOTE_ALL_OVERFLOW_FACTS" }),
    replaces: [],
  },
  {
    name: "regenerar del CV",
    base: practicing,
    action: () => ({
      type: "PROPOSE_FACTS_FROM_CV",
      confirmReplaceWork: true,
    }),
    replaces: [],
  },
  {
    name: "continuar a habilidades",
    base: customBase,
    action: () => ({ type: "PROCEED_TO_SKILLS" }),
    replaces: [],
  },
  {
    name: "preferir habilidad sin hechos",
    base: () => apply(createEmptyGuestState()),
    action: () => ({
      type: "START_GUEST_CASE",
      preferredSkill: "presentarse",
    }),
    replaces: [],
  },
  {
    name: "elegir habilidad",
    base: practicing,
    action: () => ({
      type: "SELECT_SKILL",
      skill: "explicar-proyecto",
      ...flags,
    }),
    replaces: [],
  },
  {
    name: "enviar",
    base: practicing,
    action: (s) => ({
      type: "SUBMIT_ATTEMPT",
      submissionId: "turnId" in s.step ? s.step.turnId : "",
      draft: "I built the inventory API.",
    }),
    replaces: [],
  },
  {
    name: "reintentar",
    base: reviewing,
    action: () => ({ type: "START_RETRY" }),
    replaces: [],
  },
  {
    name: "pregunta nueva",
    base: () => submitted(retrying()),
    action: () => ({ type: "START_TRANSFER" }),
    replaces: [],
  },
  {
    name: "completar",
    base: finishing,
    action: () => ({ type: "COMPLETE_PRACTICE" }),
    replaces: [],
  },
  {
    name: "cargar otro CV",
    base: practicing,
    action: () => ({
      type: "LOAD_CV_PREPARATION",
      fileName: "otro.pdf",
      pages: [
        { pageNumber: 1, text: "Construí un panel de métricas internas." },
      ],
      confirmReplaceWork: true,
    }),
    replaces: ["guided", "cv"],
  },
  {
    name: "sin CV",
    base: practicing,
    action: () => ({
      type: "SUBMIT_GUIDED_ANSWERS",
      confirmReplaceWork: true,
    }),
    replaces: ["cv"],
  },
  {
    name: "caso de ejemplo",
    base: practicing,
    action: () => ({
      type: "SWITCH_TO_SAMPLE_CASE",
      confirmReplaceWork: true,
    }),
    replaces: ["vacancy", "guided", "cv"],
  },
  {
    name: "decidir en el caso de ejemplo",
    base: () =>
      apply(
        createInitialGuestState(),
        { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
        { type: "SELECT_SKILL", skill: "presentarse" },
      ),
    action: () => ({
      type: "DECIDE_AMBIGUOUS_FACT",
      decision: "equipo",
      ...flags,
    }),
    replaces: [],
  },
  {
    name: "recuperar historial",
    base: practicing,
    action: () => "replace",
    replaces: ["vacancy", "guided", "cv"],
  },
];

const TYPED = {
  draft: {
    action: (turnId: string): GuestAction => ({
      type: "UPDATE_DRAFT",
      draft: "Typed in tab B.",
      turnId,
    }),
    read: (s: GuestPracticeState) => ("draft" in s.step ? s.step.draft : ""),
    value: "Typed in tab B.",
  },
  support: {
    action: (turnId: string): GuestAction => ({
      type: "CHANGE_SUPPORT",
      level: "sin-pistas",
      turnId,
    }),
    read: (s: GuestPracticeState) =>
      "currentSupport" in s.step ? s.step.currentSupport : "",
    value: "sin-pistas",
  },
  vacancy: {
    action: (): GuestAction => ({
      type: "UPDATE_VACANCY",
      vacancyText: "Platform engineer from tab B",
    }),
    read: (s: GuestPracticeState) => s.vacancyText,
    value: "Platform engineer from tab B",
  },
  guided: {
    action: (): GuestAction => ({
      type: "UPDATE_GUIDED_ANSWER",
      index: 0,
      text: "Respuesta de la pestaña B.",
    }),
    read: (s: GuestPracticeState) => s.guidedAnswers[0],
    value: "Respuesta de la pestaña B.",
  },
  cv: {
    action: (): GuestAction => ({
      type: "UPDATE_CV_PAGE_TEXT",
      pageNumber: 1,
      text: `${CV_LINES}\nTexto añadido en la pestaña B.`,
    }),
    read: (s: GuestPracticeState) => s.cvPages[0]?.text ?? "",
    value: `${CV_LINES}\nTexto añadido en la pestaña B.`,
  },
} as const;

for (const scenario of SCENARIOS) {
  test(`2: «${scenario.name}» no retira lo que otra pestaña teclea mientras guarda`, async () => {
    for (const [field, typed] of Object.entries(TYPED)) {
      const storage = storedWith(scenario.base());
      // Ya había algo tecleado y leído: eso sí se puede incorporar y retirar
      let tabB = readGuestStoreMemory(storage);
      const turnId = "turnId" in tabB.state.step ? tabB.state.step.turnId : "";
      const isTurnField = field === "draft" || field === "support";
      // Solo se teclea texto de CV cuando hay un CV propio cargado
      const noCv =
        tabB.state.caseId !== "custom" || tabB.state.cvPages.length === 0;
      if ((isTurnField && turnId === "") || (field === "cv" && noCv)) {
        continue;
      }
      await executeAtomicGuestTransition(
        storage,
        tabB,
        { type: "UPDATE_VACANCY", vacancyText: "Earlier vacancy" },
        options,
      );
      const tabA = readGuestStoreMemory(storage);
      tabB = tabA;

      let typedKeys: string[] = [];
      const typeInB = () => {
        if (typedKeys.length > 0) {
          return;
        }
        const before = new Set(storage.dump().map(([key]) => key));
        void executeAtomicGuestTransition(
          storage,
          tabB,
          typed.action(turnId),
          options,
        );
        typedKeys = storage
          .dump()
          .map(([key]) => key)
          .filter((key) => !before.has(key));
      };

      const action = scenario.action(tabA.state);
      const outcome =
        action === "replace"
          ? await replaceStoredGuestState(storage, createInitialGuestState(), {
              ...options,
              beforeWrite: typeInB,
            })
          : await executeAtomicGuestTransition(storage, tabA, action, {
              ...options,
              beforeWrite: typeInB,
            });
      assert.equal(outcome.result.valid, true, `${field}: ${outcome.result.reason}`);
      assert.equal(typedKeys.length, 1, `${field}: B no llegó a teclear`);

      const keys = storage.dump().map(([key]) => key);
      assert.ok(keys.includes(typedKeys[0]!), `${field}: se borró lo de B`);

      const reloaded = readGuestStoreMemory(storage).state;
      const replaced =
        scenario.replaces.includes(field) ||
        (isTurnField &&
          !("turnId" in reloaded.step && reloaded.step.turnId === turnId));
      if (!replaced) {
        assert.equal(typed.read(reloaded), typed.value, field);
      } else {
        assert.notEqual(typed.read(reloaded), typed.value, field);
      }
    }
  });
}

test("2: dos pestañas tecleando campos distintos o el mismo no se borran entre sí", async () => {
  const storage = storedWith(practicing());
  let tabA = readGuestStoreMemory(storage);
  let tabB = readGuestStoreMemory(storage);
  const typeIn = async (tab: GuestStoreMemory, action: GuestAction) =>
    executeAtomicGuestTransition(storage, tab, action, options);

  // Ninguna relee: así es una pestaña antes de que le llegue el aviso
  tabA = await typeIn(tabA, { type: "UPDATE_VACANCY", vacancyText: "A one" });
  tabB = await typeIn(tabB, {
    type: "UPDATE_GUIDED_ANSWER",
    index: 1,
    text: "B one",
  });
  await typeIn(tabA, { type: "UPDATE_VACANCY", vacancyText: "A two" });
  tabB = await typeIn(tabB, { type: "UPDATE_VACANCY", vacancyText: "B last" });

  const reloaded = readGuestStoreMemory(storage).state;
  assert.equal(reloaded.guidedAnswers[1], "B one");
  assert.equal(reloaded.vacancyText, "B last");

  // Guardar desde la pestaña atrasada incorpora todo y no deja claves sueltas
  await executeAtomicGuestTransition(
    storage,
    tabB,
    { type: "ADD_CUSTOM_FACT", text: "Documenté el servicio." },
    options,
  );
  const after = readGuestStoreMemory(storage);
  assert.equal(after.state.vacancyText, "B last");
  assert.equal(after.state.guidedAnswers[1], "B one");
  assert.deepEqual(after.typedKeys, []);
  assert.equal(
    storage.dump().filter(([key]) => key.includes(".typed.")).length,
    0,
  );
});

test("2: el turno de una preparación nueva no recoge un borrador anterior", () => {
  const first = apply(customBase(), {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
  const second = apply(
    first,
    { type: "SWITCH_TO_SAMPLE_CASE", confirmReplaceWork: true },
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "yo" },
    { type: "SELECT_SKILL", skill: "presentarse" },
  );
  const third = apply(
    apply(second, { type: "CLEAR_ALL_DATA" }),
    {
      type: "ADD_CUSTOM_FACT",
      text: "Construí la API de pagos.",
      confirmImmediately: true,
    },
    { type: "SELECT_SKILL", skill: "presentarse" },
  );
  const ids = [first, second, third].map((state) =>
    "turnId" in state.step ? state.step.turnId : "",
  );
  assert.equal(new Set(ids).size, 3);
});

// ---------- 3: borrar y páginas ----------

test("3: borrar elimina todas las claves de la app, también las que no conoce", async () => {
  const storage = storedWith(practicing());
  for (const key of [
    `${GUEST_STORAGE_KEY}.typed.cv.999`,
    `${GUEST_STORAGE_KEY}.typed.draft`,
    `${GUEST_STORAGE_KEY}.typed.vacancy#1-abc`,
    `${GUEST_STORAGE_KEY}.__lock__`,
    "solutions-cards.__storage_probe__",
    "solutions-cards.otra-cosa",
  ]) {
    storage.setItem(key, "dato personal");
  }
  storage.setItem("ajeno", "se queda");

  const outcome = await executeAtomicGuestTransition(
    storage,
    readGuestStoreMemory(storage),
    { type: "CLEAR_ALL_DATA" },
    options,
  );
  assert.equal(outcome.result.valid, true);
  assert.deepEqual(storage.dump(), [["ajeno", "se queda"]]);
});

test("3: una página fuera del límite de importación es incoherente y no se crea", () => {
  const loaded = apply(createEmptyGuestState(), {
    type: "LOAD_CV_PREPARATION",
    fileName: "cv.pdf",
    pages: [{ pageNumber: 999, text: "Construí la API de inventario en Go." }],
  });
  assert.equal(loaded.cvPages[0]!.pageNumber, 1);

  const status = (mutate: (draft: ReturnType<typeof JSON.parse>) => void) => {
    const draft = JSON.parse(JSON.stringify(loaded));
    mutate(draft);
    return deserializeGuestState(
      JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state: draft }),
    ).status;
  };
  assert.equal(status(() => undefined), "ok");
  for (const page of [0, MAX_CV_PAGES + 1, 999, 1.5]) {
    assert.equal(status((d) => (d.cvPages[0].pageNumber = page)), "corrupt");
    assert.equal(status((d) => (d.facts[0].sourcePage = page)), "corrupt");
  }
  assert.equal(
    status((d) => d.cvPages.push({ ...d.cvPages[0] })),
    "corrupt",
  );
});

// ---------- 4: sujeto, verbo y objeto en la misma cláusula ----------

function ideas(
  text: string,
  decision: "yo" | "equipo" = "yo",
  skill: "explicar-proyecto" | "presentarse" = "explicar-proyecto",
): string[] {
  const ready = apply(
    createInitialGuestState(),
    { type: "DECIDE_AMBIGUOUS_FACT", decision },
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

test("4: con dos sujetos o sin poder separar las cláusulas no se cuenta", () => {
  for (const text of [
    "I reduced costs while Ana reduced latency.",
    "I reduced costs and Ana reduced latency.",
    "I reduced costs but Ana reduced the response time.",
    "I reduced costs, Ana reduced latency.",
    "I reduced costs; latency was reduced by Ana.",
    "I reduced costs whereas Ana lowered latency.",
    "I reduced costs whilst ana lowered latency.",
    "I reduced costs although Ana cut latency.",
    "I reduced costs Ana lowered latency.",
    "I reduced costs Ana reduces latency.",
    "I reduced costs and Ana the latency.",
    "I reduced response time and so did Ana.",
    "I and Ana reduced response time.",
    "Ana and I reduced response time.",
    "Ana, Luis and I reduced response time.",
    "Ana thinks I reduced response time.",
    "Ana said I reduced response time.",
    "Ana reduced latency, I reduced costs.",
    "I reduced response time because Ana fixed the cache.",
    "I tested the service that reduced latency.",
    "I wrote the report when latency improved.",
    "I reduced costs & Ana the latency.",
    "I reduced costs + ana the latency.",
    "I reduced costs Ana the latency.",
    "I reduced costs ana the latency.",
    "I reduced response time, but actually Ana did.",
    "I reduced response time, thanks to Ana.",
    "In Ana's project I reduced response time.",
    "If I reduced response time.",
    "I reduced response time?",
    "I wish I reduced response time.",
    "Ana: I reduced response time.",
  ]) {
    assert.deepEqual(ideas(text), [], text);
  }
  for (const text of [
    "I migrated the billing service while Ana migrated the payments API to Node.js.",
    "I migrated billing and Ana migrated payments to Node.js.",
    "Queries were slow and Ana added indexes in PostgreSQL while I watched.",
    "Queries were slow, I tested PostgreSQL and Ana added indexes.",
  ]) {
    assert.deepEqual(ideas(text), [], text);
  }
  const role = (text: string) => ideas(text, "yo", "presentarse");
  for (const text of [
    "I’ve worked as a tester and Ana is a backend developer since 2021.",
    "Ana is a backend developer since 2021 and I help.",
    "I am sure Ana is a backend developer since 2021.",
  ]) {
    assert.deepEqual(
      role(text).filter((idea) => idea.includes("desde 2021")),
      [],
      text,
    );
  }
  for (const text of [
    "I have worked as a backend developer since 2021.",
    "Since 2021, I have worked as a backend developer.",
    "I am a backend developer since 2021.",
  ]) {
    assert.equal(
      role(text).filter((idea) => idea.includes("desde 2021")).length,
      1,
      text,
    );
  }
  for (const text of [
    "I reduced costs while the team reduced response time.",
    "The team reduced costs and I reduced response time.",
    "The team reduced costs while Ana reduced latency.",
  ]) {
    assert.deepEqual(ideas(text, "equipo"), [], text);
  }

  // Un solo sujeto, verbo y objeto juntos: sí cuenta
  for (const text of [
    "I reduced response time.",
    "Last year, I reduced the response time by 40%.",
    "I finally reduced latency in the payments API.",
    "Queries were slow, so I added indexes in PostgreSQL.",
    "I added indexes in PostgreSQL because the queries were slow.",
    "I migrated the payments service from a monolith to a Node.js API.",
    "I designed and migrated the payments API.",
  ]) {
    assert.equal(ideas(text).length, 1, text);
  }
  for (const text of [
    "The team reduced response time.",
    "We reduced latency in the API.",
  ]) {
    assert.equal(ideas(text, "equipo").length, 1, text);
  }
});

// ---------- 5: cada referencia del estado ----------

function completed(): GuestPracticeState {
  return apply(finishing(), { type: "COMPLETE_PRACTICE" });
}

function statusOf(state: unknown, version: number = GUEST_SCHEMA_VERSION) {
  return deserializeGuestState(
    JSON.stringify({ schemaVersion: version, state }),
  ).status;
}

test("5: toda referencia del estado a otro dato tiene que existir y cuadrar", () => {
  const done = completed();
  // El repaso sigue en la lista cuando la pantalla ya está en otra cosa
  const later = apply(done, { type: "SELECT_SKILL", skill: "presentarse" });
  assert.equal(statusOf(done), "ok");
  assert.equal(statusOf(later), "ok");

  type Draft = ReturnType<typeof JSON.parse>;
  const cases: Array<[GuestPracticeState, (d: Draft) => void]> = [
    [later, (d) => (d.nextReviews.presentarse.factsVersion = 999)],
    [later, (d) => (d.attempts[0].factsVersion = 999)],
    [later, (d) => (d.step.question.factsVersion = 999)],
    [later, (d) => (d.step.question.sourceFactVersions[0].factId = "x")],
    [later, (d) => d.attempts.push({ ...d.attempts[0] })],
    [later, (d) => d.facts.push({ ...d.facts[0] })],
    [later, (d) => d.overflowFacts.push({ ...d.facts[0] })],
    [done, (d) => (d.step.cycleAttemptIds[0] = "no-existe")],
    [done, (d) => (d.step.nextReview.lastAttemptId = d.attempts[0].id)],
    [done, (d) => delete d.nextReviews.presentarse],
  ];
  for (const [good, mutate] of cases) {
    const draft = JSON.parse(JSON.stringify(good));
    mutate(draft);
    assert.equal(statusOf(draft), "corrupt", String(mutate));
  }
});

test("5: un repaso que apunta a un intento inexistente no se carga como válido", () => {
  const done = completed();
  const later = apply(done, { type: "SELECT_SKILL", skill: "presentarse" });
  const orphaned = (state: GuestPracticeState) => {
    const draft = JSON.parse(JSON.stringify(state));
    draft.nextReviews.presentarse.lastAttemptId = "no-existe";
    return deserializeGuestState(
      JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state: draft }),
    );
  };

  // Se descarta solo ese repaso
  const dropped = orphaned(later);
  assert.equal(dropped.status, "ok");
  assert.deepEqual(dropped.state.nextReviews, {});
  assert.equal(dropped.state.attempts.length, later.attempts.length);

  // En la pantalla de resultado hay una copia buena y se repone
  const restored = orphaned(done);
  assert.equal(restored.status, "ok");
  assert.deepEqual(restored.state.nextReviews, done.nextReviews);
});

test("5: un repaso sin intento heredado de la versión 1 sigue cargando tras guardarse", () => {
  const sample = createInitialGuestState();
  const v1 = {
    caseId: "daniela-rios",
    personName: sample.personName,
    personRole: sample.personRole,
    targetRole: sample.targetRole,
    cvFileName: sample.cvFileName,
    cvExcerpt: sample.cvExcerpt,
    facts: sample.facts,
    ambiguousDecision: "pendiente",
    factsVersion: 1,
    phrasesInvalidatedNotice: false,
    step: { kind: "hechos" },
    attempts: [],
    nextReviews: {
      presentarse: {
        skill: "presentarse",
        dueDate: "2026-02-01",
        scheduledAt: "2026-01-31T18:00:00.000Z",
        modality: "escrito",
        recommendedSupport: "palabras-clave",
        lastAttemptId: "attempt-1-turn-1",
        factsVersion: 1,
      },
    },
    processedSubmissionIds: ["turn-1"],
    turnCounter: 1,
  };
  const migrated = deserializeGuestState(
    JSON.stringify({ schemaVersion: 1, state: v1 }),
  );
  assert.equal(migrated.status, "ok");
  assert.equal(
    migrated.state.nextReviews.presentarse?.dueDate,
    "2026-02-01",
  );
  const again = deserializeGuestState(serializeGuestState(migrated.state));
  assert.equal(again.status, "ok");
  assert.equal(again.state.nextReviews.presentarse?.dueDate, "2026-02-01");
});

test("un almacén de prueba sin más claves no confunde la lectura", () => {
  const storage: StorageLike = memoryStorage();
  assert.equal(readGuestStoreMemory(storage).state.facts.length, 0);
});
