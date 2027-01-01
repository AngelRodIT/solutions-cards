"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getLatestGuestState, useGuestPractice } from "@/components/guest-store";
import { IllustrationArt } from "@/components/icons";
import { RouteHeading } from "@/components/route-heading";
import {
  guestStateFromHistory,
  hasLocalWork,
  historyFromGuestState,
  type SavedHistory,
} from "@/lib/account/history.ts";
import { GUEST_STORAGE_KEY, saveGuestState } from "@/lib/practice";
import styles from "./account.module.css";

interface SavedItem {
  readonly actualizadoEn: string;
  readonly historial: SavedHistory;
}

interface ApiData {
  readonly error?: string;
  readonly correo?: string | null;
  readonly preparaciones?: readonly SavedItem[];
  readonly correoEnviado?: boolean;
}

type Confirmation =
  | { readonly kind: "reemplazar" }
  | { readonly kind: "recuperar"; readonly item: SavedItem; readonly raw: string | null }
  | { readonly kind: "borrar-datos" }
  | { readonly kind: "borrar-cuenta"; readonly emailSent: boolean };

interface Notice {
  readonly text: string;
  readonly failed?: boolean;
  readonly recovered?: boolean;
}

const ERRORS: Readonly<Record<string, string>> = {
  sin_backend: "La cuenta no está disponible en esta instalación.",
  servicio_no_disponible: "No pudimos conectar con el servicio de cuentas. Inténtalo de nuevo.",
  datos_de_acceso_invalidos: "Revisa el correo y usa una contraseña de 8 a 128 caracteres.",
  credenciales_incorrectas: "El correo o la contraseña no coinciden.",
  no_se_pudo_crear: "No pudimos crear la cuenta con esos datos. Si ya tienes una, entra.",
  confirma_tu_correo: "Confirma tu correo y después entra.",
  demasiados_intentos: "Demasiados intentos. Espera un momento.",
  sin_sesion: "Tu sesión terminó. Entra de nuevo.",
  historial_invalido: "No pudimos guardar este historial. Lo de tu navegador no cambió.",
  peticion_demasiado_grande: "Tu historial supera el tamaño que podemos guardar.",
  contrasena_incorrecta: "La contraseña no coincide.",
  enlace_invalido: "Ese enlace no sirve o ya venció. Cancela y pide otro correo.",
};

async function api(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ readonly ok: boolean; readonly data: ApiData }> {
  try {
    const answer = await fetch(`/api/cuenta/${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: answer.ok, data: (await answer.json()) as ApiData };
  } catch {
    return { ok: false, data: { error: "servicio_no_disponible" } };
  }
}

function readLocalRaw(): string | null {
  try {
    return window.localStorage.getItem(GUEST_STORAGE_KEY);
  } catch {
    return null;
  }
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function describe(history: SavedHistory): string {
  return [
    plural(history.hechos.length, "hecho", "hechos"),
    plural(history.intentos.length, "respuesta", "respuestas"),
    plural(history.repasos.length, "repaso", "repasos"),
  ].join(" · ");
}

const WHAT_IS_SAVED = (
  <div className="rule">
    <b>Se guarda</b>
    <p className="small">
      Hechos confirmados, respuestas enviadas en texto con sus correcciones, ayuda usada,
      repasos y el nombre del puesto.
    </p>
    <b className={styles.sideTitle}>No se guarda</b>
    <p className="small">
      El PDF ni el texto completo de tu CV, la vacante completa, tus borradores ni audio.
    </p>
  </div>
);

export function AccountFlow({ configured }: { readonly configured: boolean }) {
  const { hydrated, state } = useGuestPractice();
  // undefined: comprobando; null: sin sesión.
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [mode, setMode] = useState<"crear" | "entrar">("crear");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saved, setSaved] = useState<readonly SavedItem[] | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [secret, setSecret] = useState("");

  const fail = useCallback((error: string | undefined) => {
    if (error === "sin_sesion") {
      setEmail(null);
      setMode("entrar");
      setSaved(null);
      setConfirmation(null);
    }
    setNotice({ text: ERRORS[error ?? ""] ?? ERRORS.servicio_no_disponible!, failed: true });
  }, []);

  const loadSaved = useCallback(async () => {
    const { ok, data } = await api("historial");
    if (ok) setSaved(data.preparaciones ?? []);
    else fail(data.error);
  }, [fail]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    void api("sesion").then(({ ok, data }) => {
      if (!active) return;
      setEmail(ok ? (data.correo ?? null) : null);
      if (!ok) fail(data.error);
      else if (data.correo) void loadSaved();
    });
    return () => {
      active = false;
    };
  }, [configured, fail, loadSaved]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  function closeConfirmation() {
    setConfirmation(null);
    setSecret("");
  }

  function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const { ok, data } = await api(mode === "crear" ? "registro" : "entrar", "POST", {
        correo: form.get("correo"),
        contrasena: form.get("contrasena"),
      });
      if (!ok) return fail(data.error);
      setEmail(data.correo ?? null);
      await loadSaved();
    });
  }

  function leave() {
    void run(async () => {
      const { ok, data } = await api("salir", "POST", {});
      setEmail(null);
      setMode("entrar");
      setSaved(null);
      closeConfirmation();
      if (!ok) return fail(data.error);
      setNotice({ text: "Saliste de tu cuenta. Lo de este navegador sigue aquí." });
    });
  }

  function save(replace: boolean) {
    void run(async () => {
      const history = historyFromGuestState(getLatestGuestState());
      if (history === null) {
        setNotice({ text: "Todavía no hay hechos confirmados ni respuestas que guardar." });
        return;
      }
      const { ok, data } = await api("historial", "PUT", {
        historial: history,
        reemplazar: replace,
      });
      if (data.error === "reemplazo_requiere_confirmacion") {
        setConfirmation({ kind: "reemplazar" });
        return;
      }
      closeConfirmation();
      if (!ok) return fail(data.error);
      setNotice({ text: "Historial guardado en tu cuenta." });
      await loadSaved();
    });
  }

  function recover(item: SavedItem, confirmedRaw?: string | null) {
    setNotice(null);
    const raw = readLocalRaw();
    // Si otra pestaña cambió los datos después de confirmar, se vuelve a preguntar.
    if (hasLocalWork(raw) && confirmedRaw !== raw) {
      setConfirmation({ kind: "recuperar", item, raw });
      return;
    }
    closeConfirmation();
    const recovered = guestStateFromHistory(item.historial);
    let stored = false;
    try {
      stored = recovered !== null && saveGuestState(window.localStorage, recovered);
    } catch {
      stored = false;
    }
    if (!stored) {
      setNotice({ text: "No pudimos escribir en este navegador.", failed: true });
      return;
    }
    getLatestGuestState();
    setNotice({ text: "Historial recuperado en este navegador.", recovered: true });
  }

  function deleteData() {
    void run(async () => {
      const { ok, data } = await api("historial", "DELETE", { confirmar: true });
      closeConfirmation();
      if (!ok) return fail(data.error);
      setSaved([]);
      setNotice({ text: "Borramos los datos guardados. Tu cuenta sigue activa." });
    });
  }

  function deleteAccount(event: FormEvent<HTMLFormElement>, emailSent: boolean) {
    event.preventDefault();
    void run(async () => {
      const { ok, data } = await api("eliminar", "POST", {
        confirmar: true,
        [emailSent ? "enlace" : "contrasena"]: secret,
      });
      if (!ok) return fail(data.error);
      setSecret("");
      if (data.correoEnviado) {
        setConfirmation({ kind: "borrar-cuenta", emailSent: true });
        return;
      }
      setConfirmation(null);
      setEmail(null);
      setMode("crear");
      setSaved(null);
      setNotice({
        text: "Borramos tu cuenta y lo guardado en ella. Lo de este navegador sigue aquí.",
      });
    });
  }

  const local = hydrated ? historyFromGuestState(state) : null;

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Cuenta opcional</div>
        <RouteHeading>
          Guarda tu <em>historial.</em>
        </RouteHeading>
        <p className="lead">Sigue tus repasos desde otro dispositivo.</p>
        <div className="side side-block">{WHAT_IS_SAVED}</div>
        <IllustrationArt kind="person" />
      </section>

      <section className="sheet" aria-label="Cuenta">
        <div className="stack">
          {notice !== null && (
            <div
              className={notice.failed ? "note alert" : "note"}
              role={notice.failed ? "alert" : "status"}
            >
              <p>{notice.text}</p>
              {notice.recovered && (
                <Link className="link" href="/progreso">
                  Ver mi progreso
                </Link>
              )}
            </div>
          )}

          {!configured ? (
            <>
              <h2>La cuenta no está disponible</h2>
              <p>
                Esta instalación no tiene un servicio de cuentas configurado. Puedes practicar
                igual: tu historial queda en este navegador.
              </p>
              <div className="actions actions-flush">
                <Link className="primary" href="/progreso">
                  Seguir sin cuenta
                </Link>
              </div>
            </>
          ) : email === undefined ? (
            <p role="status">Comprobando tu sesión…</p>
          ) : email === null ? (
            <>
              <h2>{mode === "crear" ? "Crear cuenta" : "Entrar"}</h2>
              <form className="stack" method="post" onSubmit={enter}>
                <label className={styles.field}>
                  Correo
                  <input
                    name="correo"
                    type="email"
                    autoComplete="email"
                    placeholder="nombre@ejemplo.com"
                    maxLength={254}
                    required
                  />
                </label>
                <label className={styles.field}>
                  Contraseña
                  <input
                    name="contrasena"
                    type="password"
                    autoComplete={mode === "crear" ? "new-password" : "current-password"}
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </label>
                <small>Mínimo 8 caracteres</small>
                <div className="actions actions-flush">
                  <button type="submit" className="primary" disabled={busy}>
                    {mode === "crear" ? "Crear cuenta" : "Entrar"}
                  </button>
                  <Link className="link" href="/progreso">
                    Seguir sin cuenta
                  </Link>
                </div>
              </form>
              <div className="rule between">
                <span className="small">
                  {mode === "crear" ? "¿Ya tienes cuenta?" : "¿Aún no tienes cuenta?"}
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setMode(mode === "crear" ? "entrar" : "crear");
                    setNotice(null);
                  }}
                >
                  {mode === "crear" ? "Entrar" : "Crear cuenta"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="between">
                <p>
                  Entraste como <strong>{email}</strong>
                </p>
                <button type="button" className="link" disabled={busy} onClick={leave}>
                  Salir
                </button>
              </div>

              <div className="rule stack">
                <h2>Guardar mi historial</h2>
                <p className="small">
                  {local === null
                    ? "En este navegador todavía no hay hechos confirmados ni respuestas."
                    : `En este navegador: ${describe(local)}.`}
                </p>
                {confirmation?.kind === "reemplazar" ? (
                  <div className="confirm-panel" role="region" aria-label="Confirmar reemplazo">
                    <div>
                      <strong>¿Reemplazar lo guardado?</strong>
                      <p className="small">
                        Tu cuenta tiene hechos, respuestas o repasos que este navegador no
                        tiene. Se perderán. Si quieres conservarlos, cancela y recupéralos
                        primero.
                      </p>
                    </div>
                    <div className="row">
                      <button type="button" className="danger" disabled={busy} onClick={() => save(true)}>
                        Sí, reemplazar
                      </button>
                      <button type="button" className="secondary" onClick={closeConfirmation}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="actions actions-flush">
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || local === null}
                      onClick={() => save(false)}
                    >
                      Guardar historial
                    </button>
                  </div>
                )}
              </div>

              <div className="rule stack">
                <h2>Recuperar mi historial</h2>
                {saved === null ? (
                  <button type="button" className="secondary" onClick={() => void run(loadSaved)}>
                    Ver lo guardado
                  </button>
                ) : saved.length === 0 ? (
                  <p className="small">Aún no hay nada guardado en tu cuenta.</p>
                ) : (
                  <div>
                    {saved.map((item) => (
                      <div className={styles.saved} key={item.historial.caso}>
                        <div>
                          <strong>
                            {item.historial.caso === "daniela-rios"
                              ? "Caso de ejemplo"
                              : item.historial.puesto || "Mi preparación"}
                          </strong>
                          <p className="small">
                            {describe(item.historial)} · guardado el{" "}
                            {new Date(item.actualizadoEn).toLocaleDateString("es-MX")}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy || !hydrated}
                          onClick={() => recover(item)}
                        >
                          Recuperar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {confirmation?.kind === "recuperar" && (
                  <div className="confirm-panel" role="region" aria-label="Confirmar recuperación">
                    <div>
                      <strong>¿Reemplazar lo que hay en este navegador?</strong>
                      <p className="small">
                        Se perderán tus hechos, borradores, respuestas y repasos locales.
                      </p>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="danger"
                        onClick={() => recover(confirmation.item, confirmation.raw)}
                      >
                        Sí, recuperar
                      </button>
                      <button type="button" className="secondary" onClick={closeConfirmation}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="rule stack">
                <h2>Borrar</h2>
                {confirmation?.kind === "borrar-datos" ? (
                  <div className="confirm-panel" role="region" aria-label="Confirmar borrado de datos">
                    <div>
                      <strong>¿Borrar los datos guardados?</strong>
                      <p className="small">
                        Se borra todo el historial de tu cuenta. La cuenta y lo de este
                        navegador se quedan.
                      </p>
                    </div>
                    <div className="row">
                      <button type="button" className="danger" disabled={busy} onClick={deleteData}>
                        Sí, borrar datos
                      </button>
                      <button type="button" className="secondary" onClick={closeConfirmation}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : confirmation?.kind === "borrar-cuenta" ? (
                  <form
                    className="confirm-panel"
                    method="post"
                    aria-label="Confirmar borrado de cuenta"
                    onSubmit={(event) => deleteAccount(event, confirmation.emailSent)}
                  >
                    <div>
                      <strong>¿Borrar tu cuenta?</strong>
                      <p className="small" role="status">
                        {confirmation.emailSent
                          ? "Te enviamos un correo de confirmación. Copia su enlace y pégalo aquí para terminar."
                          : "Se borran la cuenta y todo su historial. No se puede deshacer. Primero te enviaremos un correo."}
                      </p>
                    </div>
                    <label className={styles.field}>
                      {confirmation.emailSent ? "Enlace del correo" : "Tu contraseña"}
                      <input
                        key={confirmation.emailSent ? "enlace" : "contrasena"}
                        type={confirmation.emailSent ? "text" : "password"}
                        autoComplete={confirmation.emailSent ? "off" : "current-password"}
                        maxLength={confirmation.emailSent ? 2048 : 128}
                        value={secret}
                        onChange={(event) => setSecret(event.target.value)}
                        required
                      />
                    </label>
                    <div className="row">
                      <button type="submit" className="danger" disabled={busy}>
                        {confirmation.emailSent ? "Borrar cuenta" : "Enviar correo"}
                      </button>
                      <button type="button" className="secondary" onClick={closeConfirmation}>
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmation({ kind: "borrar-datos" })}
                    >
                      Borrar mis datos guardados
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmation({ kind: "borrar-cuenta", emailSent: false })}
                    >
                      Borrar mi cuenta
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
