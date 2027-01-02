// Solo servidor. El navegador nunca recibe el JWT ni envía quién es el dueño.
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import {
  MAX_HISTORY_BYTES,
  parseHistory,
  type SavedHistory,
} from "./history.ts";

interface BackendConfig {
  readonly url: string;
  readonly key: string;
}

export function readBackendConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): BackendConfig | null {
  const url = env.AMPLIFY_BACKEND_URL?.trim().replace(/\/+$/, "");
  const key = env.AMPLIFY_BACKEND_PUBLISHABLE_KEY?.trim();
  if (!url || !key || !/^https?:\/\//.test(url) || !URL.canParse(url)) return null;
  return { url, key };
}

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const SESSION_COOKIE = "amplifygen3.session_token";
// La cuenta que la pantalla muestra. Solo sirve para rechazar: el dueño sale de la sesión.
const SEEN_ACCOUNT_HEADER = "x-cuenta-vista";

function json(body: unknown, status = 200, cookies: readonly string[] = []): Response {
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

class Refusal extends Error {
  readonly status: number;
  readonly details: Record<string, string>;
  constructor(code: string, status: number, details: Record<string, string> = {}) {
    super(code);
    this.status = status;
    this.details = details;
  }
}

// Nunca se registra ni se devuelve el detalle de un error.
function guarded(
  handle: (request: Request, config: BackendConfig) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const config = readBackendConfig();
    if (config === null) return json({ error: "sin_backend" }, 503);
    try {
      return await handle(request, config);
    } catch (error) {
      if (error instanceof Refusal) {
        return json({ error: error.message, ...error.details }, error.status);
      }
      return json({ error: "servicio_no_disponible" }, 503);
    }
  };
}

// En Amplify Gen 3 el runtime ya devuelve a Host el dominio público, y todas sus URL son
// https. Solo un host local admite http.
function requireSameOrigin(request: Request): void {
  const host = request.headers.get("host");
  if (host && URL.canParse(`https://${host}`)) {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(`https://${host}`).hostname);
    const expected = new URL(`${local ? "http" : "https"}://${host}`).origin;
    if (request.headers.get("origin") === expected) return;
  }
  throw new Refusal("origen_no_permitido", 403);
}

async function readBody(
  request: Request,
  keys: readonly string[],
  maxBytes = 4_096,
): Promise<Record<string, unknown>> {
  requireSameOrigin(request);
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new Refusal("peticion_invalida", 415);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > maxBytes) throw new Refusal("peticion_demasiado_grande", 413);
    chunks.push(part.value);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refusal("peticion_invalida", 400);
  }
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    !Object.keys(body).every((key) => keys.includes(key))
  ) {
    throw new Refusal("peticion_invalida", 400);
  }
  return body as Record<string, unknown>;
}

interface SessionCookie {
  readonly name: string;
  readonly value: string;
}

// Un backend desplegado usa __Host-, que otro subdominio no puede fijar (amplify.jsonc no
// activa crossSubDomainCookies, que cambiaría el prefijo). El stack local es http.
function sessionCookieName(config: BackendConfig): string {
  return config.url.startsWith("https:") ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE;
}

function sessionCookie(request: Request, config: BackendConfig): SessionCookie | null {
  const name = sessionCookieName(config);
  const value = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return value ? { name, value } : null;
}

function setCookie(name: string, value: string, maxAge: number): string {
  const secure = name.startsWith("__") ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function clearedCookies(request: Request, config: BackendConfig): string[] {
  const cookie = sessionCookie(request, config);
  return cookie ? [setCookie(cookie.name, "", 0)] : [];
}

function callAuth(
  config: BackendConfig,
  path: string,
  options: { readonly body?: unknown; readonly cookie?: SessionCookie } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    apikey: config.key,
    origin: new URL(config.url).origin,
  };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = `${options.cookie.name}=${options.cookie.value}`;
  return fetch(`${config.url}/auth/${path}`, {
    method: options.body === undefined ? "GET" : "POST",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
}

/** La cookie de sesión que fijó el backend, reescrita para el dominio de la app. */
function signedInCookie(answer: Response, config: BackendConfig): string | null {
  for (const line of answer.headers.getSetCookie()) {
    const [pair = "", ...attributes] = line.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1);
    if (name !== sessionCookieName(config) || !value) continue;
    const maxAge = attributes
      .find((attribute) => attribute.trim().toLowerCase().startsWith("max-age="))
      ?.split("=")[1];
    return setCookie(name, value, Number(maxAge) || 604_800);
  }
  return null;
}

function credentials(body: Record<string, unknown>): { email: string; password: string } {
  const email = typeof body.correo === "string" ? body.correo.trim() : "";
  const password = typeof body.contrasena === "string" ? body.contrasena : "";
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < MIN_PASSWORD ||
    password.length > MAX_PASSWORD
  ) {
    throw new Refusal("datos_de_acceso_invalidos", 400);
  }
  return { email, password };
}

async function startSession(
  request: Request,
  config: BackendConfig,
  path: "sign-up/email" | "sign-in/email",
): Promise<Response> {
  const { email, password } = credentials(await readBody(request, ["correo", "contrasena"]));
  const answer = await callAuth(config, path, {
    body: path === "sign-up/email" ? { email, password, name: "Cuenta" } : { email, password },
  });
  if (!answer.ok) {
    if (answer.status === 429) throw new Refusal("demasiados_intentos", 429);
    if (answer.status >= 500) throw new Refusal("servicio_no_disponible", 503);
    throw path === "sign-up/email"
      ? new Refusal("no_se_pudo_crear", 400)
      : new Refusal("credenciales_incorrectas", 401);
  }
  const cookie = signedInCookie(answer, config);
  if (cookie === null) throw new Refusal("confirma_tu_correo", 403);
  const { user } = (await answer.json()) as { user?: { id?: string } };
  if (!user?.id) throw new Refusal("servicio_no_disponible", 503);
  return json({ correo: email, cuenta: user.id }, 200, [cookie]);
}

export const register = guarded((request, config) =>
  startSession(request, config, "sign-up/email"),
);

export const signIn = guarded((request, config) =>
  startSession(request, config, "sign-in/email"),
);

export const signOut = guarded(async (request, config) => {
  await readBody(request, []);
  const cookie = sessionCookie(request, config);
  const cleared = clearedCookies(request, config);
  if (cookie !== null) {
    const answer = await callAuth(config, "sign-out", { body: {}, cookie }).catch(() => null);
    if (answer === null || answer.status >= 500) {
      return json({ error: "servicio_no_disponible" }, 503, cleared);
    }
  }
  return json({ ok: true }, 200, cleared);
});

export const readSession = guarded(async (request, config) => {
  const cookie = sessionCookie(request, config);
  if (cookie === null) return json({ correo: null, cuenta: null });
  const auth = createServerAuth({
    baseUrl: `${config.url}/auth`,
    publishableKey: config.key,
    headers: { cookie: `${cookie.name}=${cookie.value}` },
  });
  const { data, error } = await auth.getUser();
  if (error && error.status !== 401) throw new Refusal("servicio_no_disponible", 503);
  return json({ correo: data.user?.email ?? null, cuenta: data.user?.id ?? null });
});

/**
 * Verifica la sesión contra el backend y que sea la cuenta que la persona está viendo:
 * otra pestaña pudo cambiarla. Si no coincide no se hace nada.
 */
async function verifiedSession(request: Request, config: BackendConfig) {
  const cookie = sessionCookie(request, config);
  if (cookie === null) throw new Refusal("sin_sesion", 401);
  const answer = await callAuth(config, "token", { cookie });
  if (answer.status === 401 || answer.status === 403) throw new Refusal("sin_sesion", 401);
  const token = answer.ok ? ((await answer.json()) as { token?: unknown }).token : null;
  if (typeof token !== "string") throw new Refusal("servicio_no_disponible", 503);
  // El JWT llega directo del backend: basta leer su sujeto.
  const { sub } = JSON.parse(
    Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as { sub?: unknown };
  if (typeof sub !== "string") throw new Refusal("servicio_no_disponible", 503);
  if (request.headers.get(SEEN_ACCOUNT_HEADER) !== sub) throw new Refusal("cuenta_distinta", 409);
  return { cookie, token };
}

/** Cliente de datos con el JWT de la sesión verificada: RLS decide qué filas ve. */
async function ownData(request: Request, config: BackendConfig) {
  const { token } = await verifiedSession(request, config);
  return createClient(config.url, config.key, { webTokenProvider: () => token });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const saveHistory = guarded(async (request, config) => {
  const body = await readBody(request, ["historial", "version"], MAX_HISTORY_BYTES);
  const history = parseHistory(body.historial);
  const version = body.version ?? null;
  if (history === null || (version !== null && (typeof version !== "string" || !UUID.test(version)))) {
    throw new Refusal("historial_invalido", 400);
  }
  const data = await ownData(request, config);
  const result = await data.rpc("guardar_historial", {
    p_historial: history,
    p_version: version,
  });
  if (result.error) throw new Refusal("servicio_no_disponible", 503);
  const saved = result.data as { estado?: string; version?: string };
  if (saved.estado === "conflicto") {
    throw new Refusal(
      "reemplazo_requiere_confirmacion",
      409,
      saved.version ? { version: saved.version } : {},
    );
  }
  return json({ ok: true });
});

interface FactRow {
  hecho_id: string;
  texto: string;
  version: number;
  ambiguo: boolean;
  atribucion: string | null;
  pagina: number | null;
  posicion: number;
}

interface AttemptRow {
  id: string;
  habilidad: string;
  turno: string;
  pregunta_id: string;
  pregunta_en: string;
  modalidad: string;
  texto: string;
  apoyo_maximo: string;
  version_hechos: number;
  revision: Record<string, unknown>;
  creado_en: string;
  dia_local?: string | null;
  aplicado_a_repaso?: boolean | null;
}

interface ReviewRow {
  intento_id: string;
  habilidad: string;
  fecha: string;
  programado_en: string;
  modalidad: string;
  apoyo_recomendado: string;
  version_hechos: number;
  intervalo_dias?: number | null;
  dia_programado?: string | null;
  progresion?: string | null;
}

interface PreparationRow {
  caso: string;
  origen: string;
  puesto: string;
  decision_ambigua: string;
  version_hechos: number;
  actualizado_en: string;
  hechos: FactRow[];
  intentos: AttemptRow[];
  repasos: ReviewRow[];
}

function historyFromRow(row: PreparationRow): SavedHistory | null {
  const iso = (value: string) => new Date(value).toISOString();
  return parseHistory({
    caso: row.caso,
    origen: row.origen,
    puesto: row.puesto,
    decisionAmbigua: row.decision_ambigua,
    versionHechos: row.version_hechos,
    hechos: [...row.hechos]
      .sort((a, b) => a.posicion - b.posicion)
      .map((fact) => ({
        id: fact.hecho_id,
        texto: fact.texto,
        version: fact.version,
        ambiguo: fact.ambiguo,
        atribucion: fact.atribucion,
        pagina: fact.pagina,
      })),
    intentos: row.intentos
      .map((attempt) => ({
        id: attempt.id,
        habilidad: attempt.habilidad,
        turno: attempt.turno,
        preguntaId: attempt.pregunta_id,
        preguntaEn: attempt.pregunta_en,
        modalidad: attempt.modalidad,
        texto: attempt.texto,
        apoyoMaximo: attempt.apoyo_maximo,
        versionHechos: attempt.version_hechos,
        creadoEn: iso(attempt.creado_en),
        diaLocal: attempt.dia_local ?? null,
        aplicadoARepaso: attempt.aplicado_a_repaso ?? null,
        revision: attempt.revision,
      }))
      .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn)),
    repasos: row.repasos.map((review) => ({
      habilidad: review.habilidad,
      fecha: review.fecha,
      programadoEn: iso(review.programado_en),
      modalidad: review.modalidad,
      apoyoRecomendado: review.apoyo_recomendado,
      intentoId: review.intento_id,
      versionHechos: review.version_hechos,
      intervaloDias: review.intervalo_dias ?? null,
      diaProgramado: review.dia_programado ?? null,
      progresion: review.progresion ?? null,
    })),
  });
}

export const loadHistory = guarded(async (request, config) => {
  const data = await ownData(request, config);
  const result = await data
    .from("preparaciones")
    .select(
      "caso, origen, puesto, decision_ambigua, version_hechos, actualizado_en, hechos(*), intentos(*), repasos(*)",
    )
    .order("actualizado_en", { ascending: false });
  if (result.error) throw new Refusal("servicio_no_disponible", 503);
  // Lo que no se puede leer se anuncia con historial null, no se omite.
  const preparaciones = (result.data as unknown as PreparationRow[]).map((row) => ({
    actualizadoEn: row.actualizado_en,
    caso: row.caso,
    historial: historyFromRow(row),
  }));
  return json({ preparaciones });
});

export const deleteHistory = guarded(async (request, config) => {
  const body = await readBody(request, ["confirmar"]);
  if (body.confirmar !== true) throw new Refusal("falta_confirmacion", 400);
  const data = await ownData(request, config);
  // Hechos, intentos y repasos caen en cascada. RLS limita el borrado a lo propio.
  const result = await data.from("preparaciones").delete().not("id", "is", null);
  if (result.error) throw new Refusal("servicio_no_disponible", 503);
  return json({ ok: true });
});

/** Solo se extrae el token: el servidor nunca visita el enlace pegado. */
function deletionToken(link: unknown): string {
  if (typeof link === "string" && link.length <= 2_048) {
    const value = link.trim();
    const token = URL.canParse(value) ? new URL(value).searchParams.get("token") : value;
    if (token && /^[a-zA-Z0-9]{20,128}$/.test(token)) return token;
  }
  throw new Refusal("enlace_invalido", 400);
}

// Dos pasos: la contraseña pide un correo y el enlace de ese correo confirma el borrado.
export const deleteAccount = guarded(async (request, config) => {
  const body = await readBody(request, ["confirmar", "contrasena", "enlace"]);
  if (body.confirmar !== true) throw new Refusal("falta_confirmacion", 400);
  const confirming = body.enlace !== undefined;
  const password = typeof body.contrasena === "string" ? body.contrasena : "";
  if (!confirming && (password.length === 0 || password.length > MAX_PASSWORD)) {
    throw new Refusal("contrasena_incorrecta", 400);
  }
  const proof = confirming ? { token: deletionToken(body.enlace) } : { password };
  const { cookie } = await verifiedSession(request, config);
  const answer = await callAuth(config, "delete-user", { body: proof, cookie });
  if (!answer.ok) {
    if (answer.status === 401) throw new Refusal("sin_sesion", 401);
    if (answer.status === 429) throw new Refusal("demasiados_intentos", 429);
    if (answer.status >= 500) throw new Refusal("servicio_no_disponible", 503);
    throw new Refusal(confirming ? "enlace_invalido" : "contrasena_incorrecta", 400);
  }
  const { message } = (await answer.json()) as { message?: string };
  if (message !== "User deleted") return json({ correoEnviado: true });
  // Las filas de la persona caen con su usuario (on delete cascade).
  return json({ borrada: true }, 200, clearedCookies(request, config));
});
