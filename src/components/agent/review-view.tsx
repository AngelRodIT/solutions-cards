"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AGENT_FAULT_TYPE_LABEL,
  MAX_FAULTS,
  matchConfirmedFact,
  type AgentContext,
  type AgentFault,
  type ParseResult,
  type SummaryOrigin,
} from "@/lib/agent-handoff";
import { ArrowIcon, IllustrationArt } from "../icons";
import { RouteHeading } from "../route-heading";
import { DiscardedList } from "./report";
import styles from "./agent.module.css";

export interface Review {
  readonly origin: SummaryOrigin;
  readonly result: Extract<ParseResult, { ok: true }>;
}

export type SaveFeedback =
  | {
      readonly kind: "saved";
      readonly added: number;
      readonly alreadySaved: number;
    }
  | {
      readonly kind: "error";
      readonly message: string;
    };

function SaidAndBetter({ fault }: { readonly fault: AgentFault }) {
  return (
    <>
      <span className={styles.line}>
        <span className="small">Dije</span>
        <span lang="en" className={styles.said}>
          {fault.said}
        </span>
      </span>
      <span className={styles.line}>
        <span className="small">Mejor</span>
        <span lang="en" className="phrase">
          {fault.better}
        </span>
      </span>
    </>
  );
}

interface FaultListProps {
  readonly faults: readonly AgentFault[];
  readonly context: AgentContext;
  readonly chosen: ReadonlySet<string>;
  readonly savedIds: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
}

function FaultList({
  faults,
  context,
  chosen,
  savedIds,
  onToggle,
}: FaultListProps) {
  return (
    <ul className={styles.list}>
      {faults.map((fault) => {
        const fact = fault.missed
          ? matchConfirmedFact(fault.missed, context.facts)
          : undefined;
        const alreadySaved = savedIds.has(fault.id);
        return (
          <li key={fault.id}>
            <label className={`item ${styles.pick}`}>
              <input
                type="checkbox"
                checked={chosen.has(fault.id)}
                onChange={() => onToggle(fault.id)}
              />
              <span>
                <span className={styles.tags}>
                  <span
                    className={`tag ${styles.type} ${fault.type === "pronunciacion" ? "standby" : ""}`}
                  >
                    {AGENT_FAULT_TYPE_LABEL[fault.type]}
                  </span>
                  {alreadySaved && <span className="tag ok">Ya guardado</span>}
                </span>
                <SaidAndBetter fault={fault} />
                <span className={styles.line}>{fault.reason}</span>
                {fault.missed && (
                  <span className={`small ${styles.line}`}>
                    {fact
                      ? `Faltó mencionar tu hecho confirmado: «${fact.text}»`
                      : `Faltó, según tu agente (no coincide con ningún hecho confirmado): «${fault.missed}»`}
                  </span>
                )}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

interface ReviewViewProps {
  readonly review: Review;
  readonly context: AgentContext;
  readonly chosen: ReadonlySet<string>;
  readonly savedIds: ReadonlySet<string>;
  readonly saveFeedback: SaveFeedback | null;
  readonly saving: boolean;
  readonly onToggle: (id: string) => void;
  readonly onSave: (practiceNow: boolean) => void;
  readonly onOpenSaved: () => void;
  readonly onPaste: () => void;
  readonly onBack: () => void;
}

function describeSavedCount(added: number, alreadySaved: number): string {
  if (added > 0 && alreadySaved === 0) {
    return added === 1
      ? "Guardamos 1 fallo para repasar en 1 día."
      : `Guardamos ${added} fallos para repasar en 1 día.`;
  }
  if (added > 0 && alreadySaved > 0) {
    const addedLabel =
      added === 1 ? "1 fallo nuevo" : `${added} fallos nuevos`;
    const keptLabel =
      alreadySaved === 1
        ? "1 fallo ya estaba guardado y conservó su calendario."
        : `${alreadySaved} fallos ya estaban guardados y conservaron su calendario.`;
    return `Guardamos ${addedLabel} para repasar en 1 día. ${keptLabel}`;
  }
  return alreadySaved === 1
    ? "Ese fallo ya estaba guardado: no se duplicó y conserva su calendario."
    : "Esos fallos ya estaban guardados: no se duplicaron y conservan su calendario.";
}

export function ReviewView({
  review,
  context,
  chosen,
  savedIds,
  saveFeedback,
  saving,
  onToggle,
  onSave,
  onOpenSaved,
  onPaste,
  onBack,
}: ReviewViewProps) {
  const { faults, discarded, duplicates, overLimit } = review.result;
  const language = faults.filter((f) => f.type !== "pronunciacion");
  const pronunciation = faults.filter((f) => f.type === "pronunciacion");

  const [requests, setRequests] = useState(0);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (requests > 0 && saveFeedback?.kind === "saved") {
      savedHeading.current?.focus();
    }
  }, [requests, saveFeedback]);

  const listProps = { context, chosen, savedIds, onToggle };

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Conversación opcional</div>
        <RouteHeading>
          ¿Qué quieres <em>practicar?</em>
        </RouteHeading>
        <p className="lead">
          Marca solo los cambios que reconoces. Las sugerencias de tu agente no
          crean ni modifican tus hechos.
        </p>
        <div className="side">
          <div className="rule side-block">
            <strong>
              {review.origin === "ejemplo"
                ? "Resumen de ejemplo"
                : "Resumen pegado"}
            </strong>
            <p className="small">
              {review.origin === "ejemplo"
                ? "Es ficticio y no viene de tu agente."
                : "Es lo que escribió tu agente, sin comprobar."}
            </p>
            <div className={styles.sideActions}>
              {savedIds.size > 0 && (
                <button type="button" className="link" onClick={onOpenSaved}>
                  Mis fallos guardados ({savedIds.size})
                </button>
              )}
              <button type="button" className="link" onClick={onPaste}>
                {review.origin === "ejemplo"
                  ? "Pegar mi resumen"
                  : "Pegar otro resumen"}
              </button>
              <button type="button" className="link" onClick={onBack}>
                Volver al mensaje
              </button>
            </div>
          </div>
        </div>
        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Fallos del resumen">
        <div className="stack">
          {review.origin === "ejemplo" && (
            <p className="note yellow">
              <strong>Ejemplo.</strong> Estos fallos son ficticios.
            </p>
          )}
          {(discarded.length > 0 || overLimit > 0 || duplicates > 0) && (
            <div className="note" role="status">
              <strong>No usamos todo el resumen</strong>
              {discarded.length > 0 && <DiscardedList discarded={discarded} />}
              {overLimit > 0 && (
                <p>
                  Usamos los primeros {MAX_FAULTS} fallos; dejamos fuera{" "}
                  {overLimit}.
                </p>
              )}
              {duplicates > 0 && <p>Fallos repetidos: {duplicates}.</p>}
            </div>
          )}

          <div className="between">
            <h2>Correcciones</h2>
            <span className="small" aria-live="polite">
              {chosen.size} de {faults.length} en tu selección
            </span>
          </div>
          {language.length > 0 ? (
            <FaultList faults={language} {...listProps} />
          ) : (
            <p className="small">Tu resumen no trae correcciones de texto.</p>
          )}

          {pronunciation.length > 0 && (
            <div className="rule">
              <h3>Pronunciación, según tu agente</h3>
              <p className="small">
                Es una opinión, no una medición. No cuenta como práctica oral.
              </p>
              <FaultList faults={pronunciation} {...listProps} />
            </div>
          )}

          {saveFeedback?.kind === "error" && (
            <p className="note alert" role="alert">
              {saveFeedback.message}
            </p>
          )}

          <div className="actions actions-flush">
            <button
              type="button"
              className="primary"
              disabled={chosen.size === 0 || saving}
              onClick={() => onSave(true)}
            >
              {saving ? "Guardando…" : "Guardar y practicar ahora"}{" "}
              <ArrowIcon />
            </button>
            <button
              type="button"
              className="secondary"
              disabled={chosen.size === 0 || saving}
              onClick={() => {
                setRequests((count) => count + 1);
                onSave(false);
              }}
            >
              Guardar para repasar
            </button>
          </div>

          {saveFeedback?.kind === "saved" && (
            <div className="rule stack" role="status">
              <div className="note yellow">
                <h2 ref={savedHeading} tabIndex={-1}>
                  Guardados en este navegador
                </h2>
                <p>
                  {describeSavedCount(
                    saveFeedback.added,
                    saveFeedback.alreadySaved,
                  )}
                </p>
                <p className="small">
                  Se repasan por escrito con intervalos de 1, 3 y 7 días, sin
                  tocar tus hechos ni contar como práctica oral. Se guardan solo
                  en este navegador (no en cuenta) y se borran con «Borrar mis
                  datos».
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={onOpenSaved}
                  >
                    Repasar mis fallos <ArrowIcon />
                  </button>
                  <Link className="link" href="/progreso">
                    Ver en Progreso
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
