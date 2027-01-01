"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_FAULTS,
  getChosenFaults,
  matchConfirmedFact,
  type AgentContext,
  type AgentFault,
  type FaultType,
  type ParseResult,
  type SummaryOrigin,
} from "@/lib/agent-handoff";
import { IllustrationArt } from "../icons";
import { RouteHeading } from "../route-heading";
import { DiscardedList } from "./report";
import styles from "./agent.module.css";

export interface Review {
  readonly origin: SummaryOrigin;
  readonly result: Extract<ParseResult, { ok: true }>;
}

const TYPE_LABEL: Readonly<Record<FaultType, string>> = {
  gramatica: "Gramática",
  vocabulario: "Vocabulario",
  claridad: "Claridad",
  pronunciacion: "Pronunciación · según tu agente",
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
  readonly onToggle: (id: string) => void;
}

function FaultList({ faults, context, chosen, onToggle }: FaultListProps) {
  return (
    <ul className={styles.list}>
      {faults.map((fault) => {
        const fact = fault.missed
          ? matchConfirmedFact(fault.missed, context.facts)
          : undefined;
        return (
          <li key={fault.id}>
            <label className={`item ${styles.pick}`}>
              <input
                type="checkbox"
                checked={chosen.has(fault.id)}
                onChange={() => onToggle(fault.id)}
              />
              <span>
                <span
                  className={`tag ${styles.type} ${fault.type === "pronunciacion" ? "standby" : ""}`}
                >
                  {TYPE_LABEL[fault.type]}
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
  readonly kept: boolean;
  readonly onToggle: (id: string) => void;
  readonly onKeep: () => void;
  readonly onPaste: () => void;
  readonly onBack: () => void;
}

export function ReviewView({
  review,
  context,
  chosen,
  kept,
  onToggle,
  onKeep,
  onPaste,
  onBack,
}: ReviewViewProps) {
  const { faults, discarded, duplicates, overLimit } = review.result;
  const language = faults.filter((f) => f.type !== "pronunciacion");
  const pronunciation = faults.filter((f) => f.type === "pronunciacion");
  const picked = getChosenFaults(faults, chosen, context.facts, review.origin);

  const [requests, setRequests] = useState(0);
  const keptHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (requests > 0) {
      keptHeading.current?.focus();
    }
  }, [requests]);

  const listProps = { context, chosen, onToggle };

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Conversación opcional</div>
        <RouteHeading>
          ¿Qué quieres <em>practicar?</em>
        </RouteHeading>
        <p className="lead">
          Marca solo los cambios que reconoces. Las sugerencias de tu agente no
          modifican tus hechos.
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

          <div className="actions actions-flush">
            <button
              type="button"
              className="primary"
              disabled={chosen.size === 0}
              onClick={() => {
                onKeep();
                setRequests((count) => count + 1);
              }}
            >
              Elegir para practicar
            </button>
          </div>

          {kept && picked.length > 0 && (
            <div className="rule">
              <h2 ref={keptHeading} tabIndex={-1}>
                Elegidos para practicar
              </h2>
              <ul className={styles.list}>
                {picked.map((fault) => (
                  <li key={fault.id} className={styles.picked}>
                    <span className="small">{TYPE_LABEL[fault.type]}</span>
                    <SaidAndBetter fault={fault} />
                  </li>
                ))}
              </ul>
              <p className="note">
                Guardarlos para repasar llegará después. Por ahora solo están en
                esta página: se pierden si recargas o sales.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
