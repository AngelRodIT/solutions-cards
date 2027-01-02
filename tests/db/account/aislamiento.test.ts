// Contra el stack local: `node --test tests/db/account/*.test.ts` con el backend arrancado.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { historyFromGuestState, type SavedHistory } from "../../../src/lib/account/history.ts";
import {
  deleteAccount,
  deleteHistory,
  loadHistory,
  readSession,
  register,
  saveHistory,
  signIn,
  signOut,
} from "../../../src/lib/account/server.ts";
import { createInitialGuestState } from "../../../src/lib/practice/index.ts";
import { apply, practicedSampleState, practicedState } from "./fixtures.ts";

function localStack(): { endpoint: string; mail_port: number } {
  const file = new URL("../../../amplify.local.json", import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { local: { endpoint: string; mail_port: number } })
    .local;
}

const url = process.env.AMPLIFY_BACKEND_URL ?? localStack().endpoint;
const mail = `http://localhost:${localStack().mail_port}/api/v1`;
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "hpk_v1.local";
assert.match(url, /^http:\/\/(localhost|127\.0\.0\.1):/, "estas pruebas solo corren en local");
process.env.AMPLIFY_BACKEND_URL = url;
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = key;

const APP = "https://app.test";
const PASSWORD = "contrasena-ficticia-123";
const TABLES = ["preparaciones", "hechos", "intentos", "repasos"] as const;

type Handler = (request: Request) => Promise<Response>;

function call(
  handler: Handler,
  { method = "POST", body, cookie, account, origin = APP }: {
    method?: string;
    body?: unknown;
    cookie?: string;
    account?: string;
    origin?: string;
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = { host: "app.test" };
  if (method !== "GET") {
    headers.origin = origin;
    headers["content-type"] = "application/json";
  }
  if (cookie) headers.cookie = cookie;
  // La cuenta que la persona tiene a la vista.
  const seen = account ?? (cookie ? accounts.get(cookie) : undefined);
  if (seen) headers["x-cuenta-vista"] = seen;
  return handler(
    new Request(`${APP}/api/cuenta`, {
      method,
      headers,
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    }),
  );
}

const accounts = new Map<string, string>();

interface Person {
  readonly email: string;
  readonly id: string;
  readonly cookie: string;
  readonly data: ReturnType<typeof createClient>;
}

async function createPerson(label: string): Promise<Person> {
  const email = `${label}-${crypto.randomUUID()}@example.com`;
  const answer = await call(register, { body: { correo: email, contrasena: PASSWORD } });
  assert.equal(answer.status, 200);
  const setCookie = answer.headers.getSetCookie()[0] ?? "";
  assert.match(setCookie, /HttpOnly; SameSite=Lax/);
  const data = createClient(url, key);
  const { error } = await data.auth.signIn.email({ email, password: PASSWORD });
  assert.equal(error, null);
  const id = (await data.auth.getSession()).data.session!.user.id;
  const cookie = setCookie.split(";")[0]!;
  accounts.set(cookie, id);
  return { email, id, cookie, data };
}

async function deletionLink(email: string): Promise<string> {
  for (let tries = 0; tries < 50; tries += 1) {
    const found = (await (
      await fetch(`${mail}/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string; Subject: string }[] };
    const message = found.messages.find((item) => item.Subject.includes("deletion"));
    if (message) {
      const { Text } = (await (await fetch(`${mail}/message/${message.ID}`)).json()) as {
        Text: string;
      };
      return Text.match(/https?:\/\/\S+token=\S+/)![0];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("no llegó el correo de confirmación");
}

async function erase(person: Person, cookie = person.cookie): Promise<void> {
  const asked = await call(deleteAccount, {
    cookie,
    body: { confirmar: true, contrasena: PASSWORD },
  });
  assert.deepEqual(await asked.json(), { correoEnviado: true });
  const done = await call(deleteAccount, {
    cookie,
    body: { confirmar: true, enlace: await deletionLink(person.email) },
  });
  assert.deepEqual(await done.json(), { borrada: true });
}

async function saved(person: Person) {
  const answer = await call(loadHistory, { method: "GET", cookie: person.cookie });
  assert.equal(answer.status, 200);
  const body = (await answer.json()) as { preparaciones: { historial: SavedHistory }[] };
  return body.preparaciones.map((item) => item.historial);
}

async function rows(person: Person, table: (typeof TABLES)[number]) {
  const { data, error } = await person.data.from(table).select("*");
  assert.equal(error, null, table);
  return data as Record<string, unknown>[];
}

async function counts(person: Person) {
  return Promise.all(TABLES.map(async (table) => (await rows(person, table)).length));
}

const save = (person: Person, historial: unknown, extra: Record<string, unknown> = {}) =>
  call(saveHistory, { method: "PUT", cookie: person.cookie, body: { historial, ...extra } });

const history = historyFromGuestState(practicedState())!;
let ana: Person;
let beto: Person;
const created: Person[] = [];

before(async () => {
  ana = await createPerson("ana");
  beto = await createPerson("beto");
  created.push(ana, beto);
  assert.equal((await save(ana, history)).status, 200);
});

after(async () => {
  for (const person of created) {
    const session = await call(readSession, { method: "GET", cookie: person.cookie });
    if (((await session.json()) as { correo: string | null }).correo) await erase(person);
  }
});

// El servidor asigna sus propios identificadores a los intentos.
function comparable({ intentos, repasos, ...rest }: SavedHistory) {
  return {
    ...rest,
    intentos: intentos.map((attempt) => ({ ...attempt, id: attempt.creadoEn })),
    repasos: repasos.map((review) => ({
      ...review,
      intentoId: intentos.find((attempt) => attempt.id === review.intentoId)?.creadoEn,
    })),
  };
}

test("el historial guardado se recupera igual y repetirlo no duplica", async () => {
  assert.deepEqual((await saved(ana)).map(comparable), [comparable(history)]);
  const first = await counts(ana);
  const both = await Promise.all([save(ana, history), save(ana, history)]);
  assert.deepEqual(both.map((answer) => answer.status), [200, 200]);
  assert.deepEqual(await counts(ana), first);
});

test("solo se insertan hechos confirmados, intentos en texto, ayuda y repasos", async () => {
  const state = practicedState();
  const stored = JSON.stringify(await Promise.all(TABLES.map((table) => rows(ana, table))));
  for (const secret of [
    state.cvFileName,
    state.cvExcerpt,
    state.vacancyText.split("\n")[1]!,
    "BORRADOR-QUE-NO-SE-GUARDA",
    "HECHO-PENDIENTE",
  ]) {
    assert.ok(secret.length > 5);
    assert.equal(stored.includes(secret), false, secret);
  }
  const attempts = await rows(ana, "intentos");
  assert.equal(attempts.length, history.intentos.length);
  assert.ok(attempts.every((row) => row.modalidad === "escrito" && row.apoyo_maximo));
  assert.equal((await rows(ana, "hechos")).length, history.hechos.length);
});

test("otra cuenta no lee, cambia ni borra, aun con los identificadores", async () => {
  const before = await Promise.all(TABLES.map((table) => rows(ana, table)));
  assert.deepEqual(await counts(beto), [0, 0, 0, 0]);
  assert.deepEqual(await saved(beto), []);

  const { data: session } = await beto.data.auth.getSession();
  const betoId = session.session!.user.id;
  for (const [index, table] of TABLES.entries()) {
    const id = before[index]![0]!.id as string;
    const read = await beto.data.from(table).select("*").eq("id", id);
    assert.deepEqual(read.data, [], table);
    const update = await beto.data
      .from(table)
      .update({ owner_id: betoId })
      .eq("id", id)
      .select();
    assert.deepEqual(update.data, [], table);
    const removal = await beto.data.from(table).delete().eq("id", id).select();
    assert.deepEqual(removal.data, [], table);
  }
  assert.equal(
    (await call(deleteHistory, { method: "DELETE", cookie: beto.cookie, body: { confirmar: true } }))
      .status,
    200,
  );
  assert.deepEqual(await Promise.all(TABLES.map((table) => rows(ana, table))), before);
});

test("no se puede dar de alta a nombre de otra persona ni colgar de un padre ajeno", async () => {
  const [preparation] = await rows(ana, "preparaciones");
  const [attempt] = await rows(ana, "intentos");
  const before = await counts(ana);
  const base = {
    caso: "custom",
    origen: "sin-cv",
    puesto: "",
    decision_ambigua: "pendiente",
    version_hechos: 1,
  };

  const forged = await beto.data
    .from("preparaciones")
    .insert({ ...base, owner_id: preparation!.owner_id });
  assert.ok(forged.error);

  const children = {
    hechos: { hecho_id: "ajeno", texto: "x", version: 1, ambiguo: false, posicion: 1 },
    intentos: {
      habilidad: "presentarse",
      turno: "intento",
      pregunta_id: "ajena",
      pregunta_en: "x",
      modalidad: "escrito",
      texto: "x",
      apoyo_maximo: "sin-pistas",
      version_hechos: 1,
      revision: {},
      creado_en: "2026-12-31T10:00:00.000Z",
    },
    repasos: {
      intento_id: attempt!.id,
      habilidad: "explicar-proyecto",
      fecha: "2027-01-02",
      programado_en: "2026-12-31T10:00:00.000Z",
      modalidad: "escrito",
      apoyo_recomendado: "sin-pistas",
      version_hechos: 1,
    },
  } as const;
  for (const [table, row] of Object.entries(children)) {
    const result = await beto.data
      .from(table)
      .insert({ ...row, preparacion_id: preparation!.id });
    assert.ok(result.error, table);
  }

  // Con preparación propia tampoco puede apuntar al intento de Ana.
  const own = await beto.data.from("preparaciones").insert(base).select().single();
  assert.equal(own.error, null);
  const ownId = (own.data as { id: string }).id;
  const borrowed = await beto.data
    .from("repasos")
    .insert({ ...children.repasos, preparacion_id: ownId });
  assert.ok(borrowed.error);
  const moved = await beto.data
    .from("preparaciones")
    .update({ owner_id: preparation!.owner_id })
    .eq("id", ownId);
  assert.ok(moved.error);

  assert.deepEqual(await counts(ana), before);
  await beto.data.from("preparaciones").delete().eq("id", ownId);
});

test("sin sesión no se lee ni se escribe nada", async () => {
  const anonymous = createClient(url, key);
  const [preparation] = await rows(ana, "preparaciones");
  const before = await counts(ana);
  for (const table of TABLES) {
    assert.ok((await anonymous.from(table).select("*")).error, table);
    assert.ok((await anonymous.from(table).delete().not("id", "is", null)).error, table);
    assert.ok((await anonymous.from(table).insert({ id: preparation!.id })).error, table);
  }
  const rpc = await anonymous.rpc("guardar_historial", { p_historial: history });
  assert.ok(rpc.error);

  for (const [handler, method, body] of [
    [loadHistory, "GET", undefined],
    [saveHistory, "PUT", { historial: history }],
    [deleteHistory, "DELETE", { confirmar: true }],
    [deleteAccount, "POST", { confirmar: true, contrasena: PASSWORD }],
  ] as const) {
    assert.equal((await call(handler, { method, body })).status, 401);
    const forged = await call(handler, {
      method,
      body,
      cookie: "amplifygen3.session_token=inventada",
    });
    assert.equal(forged.status, 401);
  }
  assert.deepEqual(await counts(ana), before);
});

test("el dueño sale de la sesión: un owner_id o user_id del navegador se rechaza", async () => {
  const [{ owner_id: anaId }] = (await rows(ana, "preparaciones")) as [{ owner_id: string }];
  for (const body of [
    { historial: history, owner_id: anaId },
    { historial: history, user_id: anaId },
    { historial: { ...history, owner_id: anaId } },
    { historial: { ...history, hechos: [{ ...history.hechos[0], owner_id: anaId }] } },
    { historial: { ...history, intentos: [{ ...history.intentos[0], user_id: anaId }], repasos: [] } },
  ]) {
    const answer = await call(saveHistory, { method: "PUT", cookie: beto.cookie, body });
    assert.equal(answer.status, 400);
  }
  assert.deepEqual(await counts(beto), [0, 0, 0, 0]);

  // Ni siquiera llamando a la función con un owner_id dentro del historial.
  const rpc = await beto.data.rpc("guardar_historial", {
    p_historial: { ...history, owner_id: anaId },
  });
  assert.equal(rpc.error, null);
  assert.ok((await rows(beto, "preparaciones")).every((row) => row.owner_id !== anaId));
  await beto.data.from("preparaciones").delete().not("id", "is", null);
});

test("un fallo a medias no deja datos parciales", async () => {
  const broken = {
    ...history,
    repasos: history.repasos.map((review) => ({ ...review, intentoId: "no-existe" })),
  };
  assert.ok(broken.repasos.length > 0);
  assert.equal((await save(beto, broken)).status, 400);
  const direct = await beto.data.rpc("guardar_historial", { p_historial: broken });
  assert.ok(direct.error);
  assert.deepEqual(await counts(beto), [0, 0, 0, 0]);

  // Falla en la última fila de hechos, después de insertar la preparación.
  const invalidRow = {
    ...history,
    hechos: [...history.hechos, { ...history.hechos[0]!, id: "otro", version: 0 }],
  };
  const partial = await beto.data.rpc("guardar_historial", { p_historial: invalidRow });
  assert.ok(partial.error);
  assert.deepEqual(await counts(beto), [0, 0, 0, 0]);
});

interface Answer {
  readonly error?: string;
  readonly version?: string;
}

async function conflict(answer: Response): Promise<string> {
  assert.equal(answer.status, 409);
  const body = (await answer.json()) as Answer;
  assert.equal(body.error, "reemplazo_requiere_confirmacion");
  assert.ok(body.version);
  return body.version;
}

const fewer = (source: SavedHistory): SavedHistory => ({
  ...source,
  intentos: source.intentos.slice(0, 1),
  repasos: [],
});

test("reemplazar lo guardado exige confirmación", async () => {
  const before = await saved(ana);
  const version = await conflict(await save(ana, fewer(history)));
  assert.deepEqual(await saved(ana), before);
  assert.equal((await save(ana, fewer(history), { version })).status, 200);
  assert.deepEqual((await saved(ana)).map(comparable), [comparable(fewer(history))]);
  assert.equal((await save(ana, history)).status, 200);
  assert.deepEqual((await saved(ana)).map(comparable), [comparable(history)]);
});

test("una confirmación no borra lo que se guardó después del aviso", async () => {
  const dora = await createPerson("dora");
  created.push(dora);
  assert.equal((await save(dora, history)).status, 200);
  const version = await conflict(await save(dora, fewer(history)));

  // Otra sesión de la misma cuenta guarda una respuesta nueva.
  const later = {
    ...history,
    intentos: [
      ...history.intentos,
      { ...history.intentos[0]!, id: "posterior", creadoEn: "2026-12-31T23:00:00.000Z" },
    ],
  };
  assert.equal((await save(dora, later)).status, 200);

  const again = await conflict(await save(dora, fewer(history), { version }));
  assert.notEqual(again, version);
  assert.equal((await saved(dora))[0]!.intentos.length, later.intentos.length);
  assert.equal((await save(dora, fewer(history), { version: again })).status, 200);
  assert.equal((await saved(dora))[0]!.intentos.length, 1);
});

// La preparación guardada se distingue de la instantánea en un solo campo.
const ONLY = {
  puesto: (source: SavedHistory): SavedHistory => ({ ...source, puesto: "Otro puesto" }),
  atribucion: (source: SavedHistory): SavedHistory => ({
    ...source,
    hechos: source.hechos.map((fact) => ({ ...fact, atribucion: "equipo" as const })),
  }),
  "decisión ambigua": (source: SavedHistory): SavedHistory => ({
    ...source,
    decisionAmbigua: "equipo",
  }),
};
const mine: SavedHistory = {
  ...history,
  decisionAmbigua: "yo",
  hechos: history.hechos.map((fact) => ({ ...fact, atribucion: "yo" as const })),
};

async function replace(person: Person, historial: SavedHistory): Promise<void> {
  const answer = await save(person, historial);
  if (answer.status === 200) return;
  const version = await conflict(answer);
  assert.equal((await save(person, historial, { version })).status, 200);
}

for (const [field, change] of Object.entries(ONLY)) {
  test(`una confirmación caducada no pierde un cambio posterior: solo ${field}`, async () => {
    const iris = await createPerson("iris");
    created.push(iris);
    const extra = { ...mine.intentos[0]!, id: "extra", creadoEn: "2026-12-31T23:30:00.000Z" };
    assert.equal((await save(iris, { ...mine, intentos: [...mine.intentos, extra] })).status, 200);
    const version = await conflict(await save(iris, mine));

    // Otra sesión confirma después una instantánea que solo se distingue en un campo.
    await replace(iris, change(mine));
    const again = await conflict(await save(iris, mine, { version }));
    assert.deepEqual((await saved(iris)).map(comparable), [comparable(change(mine))]);
    assert.equal((await save(iris, mine, { version: again })).status, 200);
    assert.deepEqual((await saved(iris)).map(comparable), [comparable(mine)]);
  });

  test(`sin versión pide confirmación si se perdería algo: solo ${field}`, async () => {
    const juan = await createPerson("juan");
    created.push(juan);
    assert.equal((await save(juan, mine)).status, 200);
    await conflict(await save(juan, change(mine)));
    assert.deepEqual((await saved(juan)).map(comparable), [comparable(mine)]);
  });
}

test("confirmar después de que otra sesión borrase lo guardado vuelve a preguntar", async () => {
  const lola = await createPerson("lola");
  created.push(lola);
  assert.equal((await save(lola, history)).status, 200);
  const version = await conflict(await save(lola, fewer(history)));
  await call(deleteHistory, { method: "DELETE", cookie: lola.cookie, body: { confirmar: true } });

  const answer = await save(lola, fewer(history), { version });
  assert.equal(answer.status, 409);
  assert.deepEqual(await answer.json(), { error: "reemplazo_requiere_confirmacion" });
  assert.deepEqual(await counts(lola), [0, 0, 0, 0]);
  assert.equal((await save(lola, fewer(history))).status, 200);
});

test("el uso normal no pide confirmación", async () => {
  const kika = await createPerson("kika");
  created.push(kika);
  const empty = { ...history, puesto: "", intentos: history.intentos.slice(0, 1), repasos: [] };
  assert.equal((await save(kika, empty)).status, 200);

  // Repetir, incluso con una versión vieja, no pide nada.
  assert.equal((await save(kika, empty)).status, 200);
  assert.equal((await save(kika, empty, { version: crypto.randomUUID() })).status, 200);

  // Añadir puesto, hecho, atribución, decisión, respuestas y repasos.
  const more: SavedHistory = {
    ...history,
    decisionAmbigua: "yo",
    versionHechos: history.versionHechos + 1,
    hechos: [...history.hechos, { ...history.hechos[0]!, id: "nuevo", atribucion: "yo" }],
  };
  assert.equal((await save(kika, more)).status, 200);
  assert.deepEqual((await saved(kika)).map(comparable), [comparable(more)]);

  // Añadir un hecho en el caso de ejemplo, como lo hace la pantalla.
  const sample = practicedSampleState();
  assert.equal((await save(kika, historyFromGuestState(sample))).status, 200);
  const extended = apply(sample, [
    { type: "ADD_CUSTOM_FACT", text: "Documenté el servicio.", confirmImmediately: true },
  ]);
  assert.equal((await save(kika, historyFromGuestState(extended))).status, 200);
});

test("descartar un hecho del ejemplo, practicar, restaurarlo y confirmarlo guarda sin pedir confirmación", async () => {
  const mara = await createPerson("mara");
  created.push(mara);
  const practiced = apply(createInitialGuestState(), [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo" },
    { type: "DISCARD_FACT", factId: "payments-migration" },
    { type: "PROCEED_TO_SKILLS" },
    { type: "SELECT_SKILL", skill: "presentarse" },
    { type: "UPDATE_DRAFT", draft: "I have worked as a backend developer since 2021." },
    { type: "SUBMIT_ATTEMPT", submissionId: "db-restore-1" },
  ]);
  assert.equal((await save(mara, historyFromGuestState(practiced))).status, 200);

  const restored = apply(practiced, [
    { type: "RESTORE_FACT", factId: "payments-migration" },
    { type: "CONFIRM_FACT", factId: "payments-migration" },
  ]);
  const restoredHistory = historyFromGuestState(restored)!;
  assert.equal((await save(mara, restoredHistory)).status, 200);
  assert.deepEqual((await saved(mara)).map(comparable), [comparable(restoredHistory)]);
});

test("restaurar el hecho ambiguo descartado como logro del equipo guarda sin pedir confirmación", async () => {
  const omar = await createPerson("omar");
  created.push(omar);
  const discarded = apply(createInitialGuestState(), [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "descartar" },
    { type: "PROCEED_TO_SKILLS" },
    { type: "SELECT_SKILL", skill: "explicar-proyecto" },
    { type: "UPDATE_DRAFT", draft: "I migrated the payments service." },
    { type: "SUBMIT_ATTEMPT", submissionId: "db-ambiguous-1" },
  ]);
  assert.equal((await save(omar, historyFromGuestState(discarded))).status, 200);

  const restoredAsTeam = apply(discarded, [
    { type: "DECIDE_AMBIGUOUS_FACT", decision: "equipo", abandonUnfinishedCycle: true },
  ]);
  const restoredHistory = historyFromGuestState(restoredAsTeam)!;
  assert.equal((await save(omar, restoredHistory)).status, 200);
  assert.deepEqual((await saved(omar)).map(comparable), [comparable(restoredHistory)]);
});

test("sin versión, reasignar un repaso guardado a otro intento exige confirmación", async () => {
  const nora = await createPerson("nora");
  created.push(nora);
  assert.equal((await save(nora, history)).status, 200);

  const [review] = history.repasos;
  assert.ok(review);
  const otherAttempt = history.intentos.find(
    (attempt) => attempt.habilidad === review.habilidad && attempt.id !== review.intentoId,
  );
  assert.ok(otherAttempt);

  const reassigned: SavedHistory = {
    ...history,
    repasos: [{ ...review, intentoId: otherAttempt.id }],
  };
  const version = await conflict(await save(nora, reassigned));
  assert.deepEqual((await saved(nora)).map(comparable), [comparable(history)]);
  assert.equal((await save(nora, reassigned, { version })).status, 200);
  assert.deepEqual((await saved(nora)).map(comparable), [comparable(reassigned)]);
});

test("si la sesión cambió de cuenta, no lee, guarda ni borra", async () => {
  const eva = await createPerson("eva");
  const fran = await createPerson("fran");
  created.push(eva, fran);
  assert.equal((await save(fran, history)).status, 200);
  const before = await Promise.all(TABLES.map((table) => rows(fran, table)));

  // La pestaña sigue mostrando a Eva, pero el navegador ya tiene la sesión de Fran.
  for (const [handler, method, body] of [
    [loadHistory, "GET", undefined],
    [saveHistory, "PUT", { historial: fewer(history) }],
    [deleteHistory, "DELETE", { confirmar: true }],
    [deleteAccount, "POST", { confirmar: true, contrasena: PASSWORD }],
  ] as const) {
    for (const account of [eva.id, ""]) {
      const answer = await call(handler, { method, body, cookie: fran.cookie, account });
      assert.equal(answer.status, 409, method);
      assert.deepEqual(await answer.json(), { error: "cuenta_distinta" });
    }
  }
  assert.deepEqual(await Promise.all(TABLES.map((table) => rows(fran, table))), before);
  assert.deepEqual(await counts(eva), [0, 0, 0, 0]);
});

test("lo guardado queda siempre igual a la instantánea aceptada", async () => {
  const gael = await createPerson("gael");
  created.push(gael);
  assert.equal((await save(gael, history)).status, 200);

  // Mismo momento, pregunta y texto, pero otra habilidad y otra revisión.
  const other = (skill: string) =>
    skill === "presentarse" ? "explicar-proyecto" : "presentarse";
  const changed: SavedHistory = {
    ...history,
    intentos: history.intentos.map((attempt) => ({
      ...attempt,
      habilidad: other(attempt.habilidad),
      revision: { ...attempt.revision, nextTurnTip: "Otro consejo." },
    })),
    repasos: history.repasos.map((review) => ({ ...review, habilidad: other(review.habilidad) })),
  };
  const first = await save(gael, changed);
  if (first.status === 409) {
    const { version } = (await first.json()) as Answer;
    assert.equal((await save(gael, changed, { version })).status, 200);
  } else {
    assert.equal(first.status, 200);
  }
  assert.deepEqual((await saved(gael)).map(comparable), [comparable(changed)]);

  // Repetir sin cambios no pide nada ni duplica.
  const total = await counts(gael);
  assert.equal((await save(gael, changed)).status, 200);
  assert.deepEqual(await counts(gael), total);
  assert.deepEqual((await saved(gael)).map(comparable), [comparable(changed)]);
});

test("una preparación ilegible se anuncia en vez de omitirse", async () => {
  const hugo = await createPerson("hugo");
  created.push(hugo);
  assert.equal((await save(hugo, history)).status, 200);
  const blank = await hugo.data.from("hechos").update({ texto: " " }).not("id", "is", null);
  assert.equal(blank.error, null);
  const answer = await call(loadHistory, { method: "GET", cookie: hugo.cookie });
  const { preparaciones } = (await answer.json()) as {
    preparaciones: { caso: string; historial: unknown }[];
  };
  assert.deepEqual(
    preparaciones.map(({ caso, historial }) => ({ caso, historial })),
    [{ caso: "custom", historial: null }],
  );
});

test("rechaza otro origen y tamaños excesivos", async () => {
  const foreign = await call(saveHistory, {
    method: "PUT",
    cookie: ana.cookie,
    origin: "http://otro.test",
    body: { historial: history },
  });
  assert.equal(foreign.status, 403);
  const huge = await save(ana, { ...history, puesto: "x".repeat(3 * 1024 * 1024) });
  assert.equal(huge.status, 413);
});

test("entrar, salir y borrar datos y cuenta", async () => {
  const carla = await createPerson("carla");
  created.push(carla);
  assert.equal((await save(carla, history)).status, 200);

  const wrong = await call(signIn, {
    body: { correo: carla.email, contrasena: "otra-contrasena" },
  });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.headers.getSetCookie(), []);

  const entered = await call(signIn, { body: { correo: carla.email, contrasena: PASSWORD } });
  assert.equal(entered.status, 200);
  const cookie = entered.headers.getSetCookie()[0]!.split(";")[0]!;
  accounts.set(cookie, carla.id);
  const session = await call(readSession, { method: "GET", cookie });
  assert.deepEqual(await session.json(), { correo: carla.email, cuenta: carla.id });

  const out = await call(signOut, { cookie });
  assert.equal(out.status, 200);
  assert.match(out.headers.getSetCookie()[0]!, /Max-Age=0/);
  assert.equal((await call(loadHistory, { method: "GET", cookie })).status, 401);

  const remove = (body: unknown) =>
    call(deleteAccount, { cookie: carla.cookie, body });
  assert.equal((await remove({ contrasena: PASSWORD })).status, 400);
  assert.equal((await remove({ confirmar: true, contrasena: "otra-contrasena" })).status, 400);

  const cleared = await call(deleteHistory, {
    method: "DELETE",
    cookie: carla.cookie,
    body: { confirmar: true },
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(await counts(carla), [0, 0, 0, 0]);

  assert.equal((await save(carla, history)).status, 200);
  assert.equal((await remove({ confirmar: true, enlace: "a".repeat(32) })).status, 400);
  assert.equal((await counts(carla))[0], 1);
  await erase(carla);
  assert.equal((await call(loadHistory, { method: "GET", cookie: carla.cookie })).status, 401);
  const gone = await call(signIn, { body: { correo: carla.email, contrasena: PASSWORD } });
  assert.equal(gone.status, 401);
});
