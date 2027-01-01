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
  getGuestStateReplaceToken,
  readGuestStoreMemory,
  replaceStoredGuestState,
  serializeGuestState,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
  type StorageLike,
  type WebLocksLike,
} from "../src/lib/practice/index.ts";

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

function ownState(...texts: readonly string[]): GuestPracticeState {
  return texts.reduce(
    (state, text) =>
      apply(state, {
        type: "ADD_CUSTOM_FACT",
        text,
        confirmImmediately: true,
      }),
    createEmptyGuestState(),
  );
}

function practicing(): GuestPracticeState {
  return apply(ownState("Construí la API de pagos en Node.js."), {
    type: "SELECT_SKILL",
    skill: "presentarse",
  });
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

function storedWith(state: GuestPracticeState): StorageLike {
  const storage = memoryStorage();
  storage.setItem(GUEST_STORAGE_KEY, serializeGuestState(state));
  return storage;
}

function freeLocks(): WebLocksLike {
  return { request: (_name, callback) => callback() };
}

/** Otra pestaña tiene el turno y no lo suelta. */
const heldLocks: WebLocksLike = {
  request: () => new Promise<never>(() => undefined),
};

function factsFrom(line: string) {
  return proposeFactsFromCvPagesWithMeta(
    [{ pageNumber: 1, text: `Experiencia\n${line}` }],
    "cv.pdf",
  );
}

test("1: una línea con dirección web no deja pasar teléfono, correo ni usuario", () => {
  const leaks = [
    "Publiqué el paquete en npmjs.com/demo, llámame al 55 1234 5678",
    "Publiqué el paquete en npmjs.com/demo, mi número es 5512345678",
    "Publiqué el paquete en npmjs.com/demo. Llámame al 300 555 0199.",
    "Publiqué el paquete en npmjs.com/demo | llámame al 55 1234 5678",
    "Publiqué el paquete en npmjs.com/demo, escribe a ana arroba ejemplo punto com",
    "Publiqué el paquete en npmjs.com/demo, mi usuario es ana_dev",
    "Publiqué el paquete en npmjs.com/demo, en Telegram soy @ana_dev",
  ];
  for (const line of leaks) {
    const facts = factsFrom(line).facts.map((fact) => fact.text);
    assert.doesNotMatch(
      facts.join(" / "),
      /1234|555|arroba|ana_dev|ll[aá]mame/i,
      line,
    );
    assert.ok(factsFrom(line).omittedContacts.length > 0, line);
  }

  const jenkins = factsFrom(
    "Automaticé despliegues con Jenkins (tel. +57 300 555 0199)",
  );
  assert.deepEqual(
    jenkins.facts.map((fact) => fact.text),
    ["Automaticé despliegues con Jenkins"],
  );
  assert.ok(jenkins.omittedContacts.some((item) => item.text.includes("0199")));
});

test("2: lo tecleado sobrevive a una recarga aunque otra pestaña no suelte el turno", () => {
  const start = apply(practicing(), {
    type: "UPDATE_VACANCY",
    vacancyText: "Backend",
  });
  const storage = storedWith(start);
  const { step } = start;
  assert.equal(step.kind, "intento");
  const turnId = step.kind === "intento" ? step.turnId : "";

  for (const action of [
    { type: "UPDATE_DRAFT", draft: "I build APIs.", turnId },
    { type: "CHANGE_SUPPORT", level: "sin-pistas", turnId },
    { type: "UPDATE_VACANCY", vacancyText: "Platform engineer" },
    { type: "UPDATE_GUIDED_ANSWER", index: 1, text: "Migré pagos." },
  ] as const) {
    void executeAtomicGuestTransition(
      storage,
      readGuestStoreMemory(storage),
      action,
      { locks: heldLocks, fence: null },
    );
  }

  const reloaded = readGuestStoreMemory(storage).state;
  assert.equal(reloaded.step.kind, "intento");
  if (reloaded.step.kind === "intento") {
    assert.equal(reloaded.step.draft, "I build APIs.");
    assert.equal(reloaded.step.currentSupport, "sin-pistas");
    assert.equal(reloaded.step.maxSupportSeen, "frase-completa");
  }
  assert.equal(reloaded.vacancyText, "Platform engineer");
  assert.equal(reloaded.guidedAnswers[1], "Migré pagos.");
});

test("2: guardar otra cosa no borra lo que otra pestaña acaba de teclear", async () => {
  const storage = storedWith(practicing());
  const options = { locks: freeLocks(), fence: null };
  const tabA = readGuestStoreMemory(storage);
  const turnId = tabA.state.step.kind === "intento" ? tabA.state.step.turnId : "";

  await executeAtomicGuestTransition(
    storage,
    tabA,
    { type: "UPDATE_DRAFT", draft: "Typed in tab A.", turnId },
    options,
  );
  await executeAtomicGuestTransition(
    storage,
    tabA,
    {
      type: "ADD_CUSTOM_FACT",
      text: "Automaticé despliegues con Terraform.",
      confirmImmediately: true,
    },
    options,
  );

  const reloaded = readGuestStoreMemory(storage).state;
  assert.equal(reloaded.facts.length, 2);
  assert.equal(
    reloaded.step.kind === "intento" ? reloaded.step.draft : "",
    "Typed in tab A.",
  );
});

test("2: un borrador antiguo no reaparece en un turno nuevo de otra preparación", async () => {
  const storage = storedWith(practicing());
  const options = { locks: freeLocks(), fence: null };
  let tab = readGuestStoreMemory(storage);
  const run = async (action: GuestAction) => {
    const outcome = await executeAtomicGuestTransition(
      storage,
      tab,
      action,
      options,
    );
    assert.equal(outcome.result.valid, true, outcome.result.reason);
    tab = outcome;
  };

  const oldTurn = "turnId" in tab.state.step ? tab.state.step.turnId : "";
  await run({ type: "UPDATE_DRAFT", draft: "Old answer.", turnId: oldTurn });
  await run({ type: "CLEAR_ALL_DATA" });
  await run({
    type: "ADD_CUSTOM_FACT",
    text: "Construí la API de pagos en Node.js.",
    confirmImmediately: true,
  });
  await run({ type: "SELECT_SKILL", skill: "presentarse" });

  const reloaded = readGuestStoreMemory(storage).state;
  assert.equal(
    reloaded.step.kind === "intento" ? reloaded.step.draft : "?",
    "",
  );
});

test("3: se registra exactamente la respuesta que se ve al enviar", () => {
  const start = practicing();
  const turnId = start.step.kind === "intento" ? start.step.turnId : "";
  const typed = apply(start, {
    type: "UPDATE_DRAFT",
    draft: "Stale text.",
    turnId,
  });
  const sent = apply(typed, {
    type: "SUBMIT_ATTEMPT",
    submissionId: turnId,
    turnId,
    draft: "What I see on screen.",
  });
  assert.equal(sent.attempts[0]?.text, "What I see on screen.");
});

test("4: editar un hecho que cambió desde que se abrió se rechaza sin pisarlo", () => {
  const opened = ownState("Construí la API de pagos en Node.js.");
  const fact = opened.facts[0]!;
  const otherTab = apply(opened, {
    type: "EDIT_FACT",
    factId: fact.id,
    text: "Construí la API de cobros en Go.",
  });
  const late = transitionGuestState(otherTab, {
    type: "EDIT_FACT",
    factId: fact.id,
    text: "Construí la API de pagos en Deno.",
    expectedVersion: fact.version,
    expectedText: fact.text,
  });
  assert.equal(late.valid, false);
  assert.equal(late.reason, "fact_changed_elsewhere");
  assert.equal(late.state.facts[0]!.text, "Construí la API de cobros en Go.");

  apply(opened, {
    type: "EDIT_FACT",
    factId: fact.id,
    text: "Construí la API de pagos en Deno.",
    expectedVersion: fact.version,
    expectedText: fact.text,
  });
});

test("5: borrar elimina los datos aunque no quede cuota para escribir", async () => {
  const backing = storedWith(practicing());
  const full: StorageLike = {
    ...backing,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  const outcome = await executeAtomicGuestTransition(
    full,
    readGuestStoreMemory(full),
    { type: "CLEAR_ALL_DATA" },
    { locks: freeLocks(), fence: null },
  );
  assert.equal(outcome.result.valid, true);
  assert.equal(backing.getItem(GUEST_STORAGE_KEY), null);
});

test("5: si los datos siguen guardados tras borrar, lo dice y no finge", async () => {
  const backing = storedWith(practicing());
  const stuck: StorageLike = {
    ...backing,
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  const outcome = await executeAtomicGuestTransition(
    stuck,
    readGuestStoreMemory(stuck),
    { type: "CLEAR_ALL_DATA" },
    { locks: freeLocks(), fence: null },
  );
  assert.equal(outcome.result.valid, false);
  assert.equal(outcome.result.reason, "clear_failed");
  assert.equal(outcome.state.facts.length, 1);
});

function ideasFor(draft: string, decision: "yo" | "equipo" = "yo"): string[] {
  const ready = apply(
    createInitialGuestState(),
    { type: "DECIDE_AMBIGUOUS_FACT", decision },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
  );
  const turnId = ready.step.kind === "intento" ? ready.step.turnId : "";
  const sent = apply(
    ready,
    { type: "UPDATE_DRAFT", draft, turnId },
    { type: "SUBMIT_ATTEMPT", submissionId: turnId },
  );
  return sent.attempts[0]!.review.communicatedIdeas.map((item) => item.idea);
}

test("6: solo se acredita una idea cuando el sujeto coincide con la atribución del hecho", () => {
  for (const draft of [
    "My colleague migrated the payments API.",
    "We migrated the payments API.",
    "John migrated the payments service and I tested the Node.js API.",
    "My colleague and I migrated the payments API.",
    "The payments API was migrated.",
    "I think my colleague migrated the payments API.",
    "Queries were slow and I saw how Ana added indexes in PostgreSQL.",
    "My manager said I reduced response time.",
  ]) {
    assert.deepEqual(ideasFor(draft), [], draft);
  }
  for (const draft of [
    "My colleague reduced response time.",
    "I reduced response time.",
  ]) {
    assert.deepEqual(ideasFor(draft, "equipo"), [], draft);
  }

  for (const draft of [
    "I migrated the payments service from a monolith to a Node.js API.",
    "I have successfully migrated the payments API.",
    "I designed and migrated the payments API.",
    "Queries were slow, so I added indexes in PostgreSQL.",
    "I reduced response time.",
  ]) {
    assert.equal(ideasFor(draft).length, 1, draft);
  }
  assert.equal(ideasFor("We reduced latency.", "equipo").length, 1);
});

test("7: con solo el rol confirmado, la pregunta nueva no pide una contribución", () => {
  let state = apply(ownState("Soy desarrolladora backend desde 2021."), {
    type: "SELECT_SKILL",
    skill: "explicar-proyecto",
  });
  for (const next of ["START_RETRY", "START_TRANSFER"] as const) {
    const turnId = "turnId" in state.step ? state.step.turnId : "";
    state = apply(
      state,
      { type: "UPDATE_DRAFT", draft: "I work in backend.", turnId },
      { type: "SUBMIT_ATTEMPT", submissionId: turnId },
      { type: next },
    );
  }
  assert.equal(state.step.kind, "transferencia");
  if (state.step.kind === "transferencia") {
    const { question } = state.step;
    assert.doesNotMatch(
      `${question.promptEn} ${question.template!.textEn}`,
      /contribution|that project|challenge|responsible for|To do it/i,
    );
    assert.match(question.promptEn, /your experience/);
  }
});

test("8: versiones inventadas o un intento distinto del historial son incoherentes", () => {
  const intento = practicing();
  const turnId = intento.step.kind === "intento" ? intento.step.turnId : "";
  const revision = apply(
    intento,
    { type: "UPDATE_DRAFT", draft: "I build APIs.", turnId },
    { type: "SUBMIT_ATTEMPT", submissionId: turnId },
  );
  const status = (state: unknown) =>
    deserializeGuestState(
      JSON.stringify({ schemaVersion: GUEST_SCHEMA_VERSION, state }),
    ).status;

  assert.equal(status(intento), "ok");
  assert.equal(status(revision), "ok");

  const invented: ReturnType<typeof JSON.parse> = structuredClone(intento);
  invented.step.question.sourceFactVersions[0].version = 999;
  assert.equal(status(invented), "corrupt");

  // Por JSON: como en disco, el intento de la revisión es otra copia
  const forged: ReturnType<typeof JSON.parse> = JSON.parse(
    JSON.stringify(revision),
  );
  forged.step.attempt.text = "Something else.";
  assert.equal(status(forged), "corrupt");

  // El orden de las claves no importa: un servidor puede devolverlas en otro
  const reordered: ReturnType<typeof JSON.parse> = JSON.parse(
    JSON.stringify(revision),
  );
  reordered.step.attempt = Object.fromEntries(
    Object.entries(reordered.step.attempt).reverse(),
  );
  assert.equal(status(reordered), "ok");
});

test("9: si acceder a indexedDB lanza SecurityError, la acción sigue sin huella", async () => {
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    get() {
      throw new DOMException("denied", "SecurityError");
    },
  });
  try {
    const storage = memoryStorage();
    const outcome = await executeAtomicGuestTransition(
      storage,
      readGuestStoreMemory(storage),
      {
        type: "ADD_CUSTOM_FACT",
        text: "Construí la API de pagos en Node.js.",
        confirmImmediately: true,
      },
      { locks: freeLocks() },
    );
    assert.equal(outcome.result.valid, true);
    assert.equal(readGuestStoreMemory(storage).state.facts.length, 1);
  } finally {
    Reflect.deleteProperty(globalThis, "indexedDB");
  }
});

test("reemplazar la preparación es atómico, se valida y respeta lo confirmado", async () => {
  const storage = storedWith(practicing());
  const options = { locks: freeLocks(), fence: null };
  const confirmed = readGuestStoreMemory(storage);
  const recovered = ownState("Automaticé despliegues con Terraform.");
  const expectedStateToken = getGuestStateReplaceToken(confirmed.state);

  // Otra pestaña teclea después de confirmar: no se pisa
  await executeAtomicGuestTransition(
    storage,
    confirmed,
    {
      type: "UPDATE_DRAFT",
      draft: "New words.",
      turnId:
        "turnId" in confirmed.state.step ? confirmed.state.step.turnId : "",
    },
    options,
  );
  const stale = await replaceStoredGuestState(storage, recovered, {
    ...options,
    expectedStateToken,
  });
  assert.equal(stale.result.reason, "active_work_exists");
  assert.equal(
    readGuestStoreMemory(storage).state.facts[0]!.text,
    confirmed.state.facts[0]!.text,
  );

  const invalid = await replaceStoredGuestState(
    storage,
    { ...recovered, factsVersion: 0 },
    options,
  );
  assert.equal(invalid.result.reason, "invalid_state");

  const replaced = await replaceStoredGuestState(storage, recovered, {
    ...options,
    expectedStateToken: getGuestStateReplaceToken(
      readGuestStoreMemory(storage).state,
    ),
  });
  assert.equal(replaced.result.valid, true);
  const after = readGuestStoreMemory(storage).state;
  // JSON no conserva las claves con undefined
  assert.deepEqual(after.facts, JSON.parse(JSON.stringify(recovered.facts)));
  assert.equal(after.step.kind, "hechos");
});
