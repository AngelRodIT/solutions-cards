"use client";

import Link from "next/link";
import {
  NAME_PLACEHOLDER,
  CONTACT_PLACEHOLDER,
  type AgentContext,
} from "@/lib/agent-handoff";
import type { GuestPracticeState } from "@/lib/practice";
import { IllustrationArt } from "../icons";
import { RouteHeading } from "../route-heading";
import { CopyBox } from "./copy-box";
import styles from "./agent.module.css";

export const AGENTS = ["ChatGPT", "Claude", "Gemini", "Grok"] as const;
export type AgentName = (typeof AGENTS)[number];

interface PrepareViewProps {
  readonly state: GuestPracticeState;
  readonly context: AgentContext;
  readonly message: string | null;
  readonly draft: string | null;
  readonly agent: AgentName;
  readonly savedCount: number;
  readonly dueCount: number;
  readonly onDraft: (draft: string | null) => void;
  readonly onAgent: (agent: AgentName) => void;
  readonly onPaste: () => void;
  readonly onExample: () => void;
  readonly onOpenSaved: () => void;
}

function MissingFacts({ state }: { readonly state: GuestPracticeState }) {
  const pending = state.facts.filter((f) => f.status === "pendiente").length;
  const confirmed = state.facts.some((f) => f.status === "confirmado");
  const [explanation, href, action] = confirmed
    ? [
        "Tus hechos confirmados solo contienen tu nombre o datos de contacto. Añade uno que cuente lo que hiciste.",
        "/hechos",
        "Ir a Hechos",
      ]
    : state.facts.length > 0
      ? [
          pending > 0
            ? `Tienes ${pending === 1 ? "1 hecho" : `${pending} hechos`} sin confirmar. Confirma al menos uno para preparar el mensaje.`
            : "No te queda ningún hecho confirmado. Recupera o añade uno para preparar el mensaje.",
          "/hechos",
          "Ir a Hechos",
        ]
      : [
          "Todavía no hay hechos. Sube tu CV o responde las preguntas sin CV y confirma lo que hiciste.",
          "/objetivo",
          "Preparar mis hechos",
        ];

  return (
    <div className="note yellow">
      <strong>Falta un hecho confirmado</strong>
      <p>{explanation}</p>
      <Link className="link" href={href}>
        {action}
      </Link>
    </div>
  );
}

export function PrepareView({
  state,
  context,
  message,
  draft,
  agent,
  savedCount,
  dueCount,
  onDraft,
  onAgent,
  onPaste,
  onExample,
  onOpenSaved,
}: PrepareViewProps) {
  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Conversación opcional</div>
        <RouteHeading>
          Habla con <em>tu agente.</em>
        </RouteHeading>
        <p className="lead">
          Conversa por voz donde ya lo haces y trae aquí lo que falló.
        </p>
        <div className="side">
          {savedCount > 0 && (
            <div className="note yellow side-block">
              <strong>
                {savedCount === 1
                  ? "Tienes 1 fallo guardado"
                  : `Tienes ${savedCount} fallos guardados`}
              </strong>
              <p className="small">
                {dueCount > 0
                  ? `${dueCount === 1 ? "1 toca repasar hoy" : `${dueCount} tocan repasar hoy`} · repaso por escrito (1, 3 y 7 días).`
                  : "Listos para repasar por escrito con intervalos de 1, 3 y 7 días."}
              </p>
              <div className={styles.sideActions}>
                <button type="button" className="link" onClick={onOpenSaved}>
                  Ver y repasar mis fallos
                </button>
                <Link className="link" href="/progreso">
                  Ver en Progreso
                </Link>
              </div>
            </div>
          )}
          <div className="note side-block" role="note">
            <strong>Tú copias y pegas.</strong>
            <p className="small">
              Esta app no se conecta con tu agente ni necesita claves o cuentas.
            </p>
          </div>
        </div>
        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Pasos para usar tu agente">
        <ol className={styles.steps}>
          <li className="stack">
            <h2>1. Elige tu agente</h2>
            <div className={styles.chips} role="group" aria-label="Tu agente">
              {AGENTS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="choice-btn"
                  aria-pressed={name === agent}
                  onClick={() => onAgent(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </li>
          <li className="stack">
            <h2>2. Copia este mensaje</h2>
            {message === null ? (
              <MissingFacts state={state} />
            ) : (
              <>
                <p className="small">
                  Lleva el puesto y tus hechos confirmados. Léelo antes de
                  copiarlo y borra lo que no quieras compartir: el filtro de
                  nombre y contacto puede no reconocerlo todo.
                </p>
                {context.redactedFacts > 0 && (
                  <p className="note">
                    Quitamos nombre o datos de contacto de{" "}
                    {context.redactedFacts === 1
                      ? "1 hecho"
                      : `${context.redactedFacts} hechos`}
                    . Revisa que las marcas «{NAME_PLACEHOLDER}» y «
                    {CONTACT_PLACEHOLDER}» estén donde esperas.
                  </p>
                )}
                {context.role === "" && (
                  <p className="note">
                    No hay un puesto definido.{" "}
                    <Link className="link" href="/objetivo">
                      Añadir el puesto
                    </Link>
                  </p>
                )}
                <CopyBox
                  label="Mensaje para tu agente"
                  value={draft ?? message}
                  copyLabel="Copiar mensaje"
                  onChange={onDraft}
                  onRestore={draft === null ? undefined : () => onDraft(null)}
                />
              </>
            )}
          </li>
          <li className="stack">
            <h2>3. Conversa por voz</h2>
            <p>
              Pega el mensaje en {agent} y activa la voz. Di «terminamos» y{" "}
              {agent} escribirá el resumen.
            </p>
          </li>
          <li className="stack">
            <h2>4. Trae el resumen</h2>
            <div className="actions actions-flush">
              <button type="button" className="secondary" onClick={onPaste}>
                Pegar resumen
              </button>
              <button type="button" className="link" onClick={onExample}>
                Ver un ejemplo
              </button>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
