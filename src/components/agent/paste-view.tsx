"use client";

import { useEffect, useRef } from "react";
import {
  MAX_SUMMARY_LENGTH,
  REPEAT_REQUEST,
  type ParseError,
  type ParseResult,
} from "@/lib/agent-handoff";
import { IllustrationArt, WarnIcon } from "../icons";
import { RouteHeading } from "../route-heading";
import { CopyBox } from "./copy-box";
import { DiscardedList } from "./report";
import styles from "./agent.module.css";

export type ParseFailure = Extract<ParseResult, { ok: false }>;

const ERROR_TEXT: Readonly<Record<ParseError, readonly [string, string]>> = {
  empty: ["No hay nada que leer", "Pega el resumen que te dio tu agente."],
  too_long: [
    "El texto es demasiado largo",
    `Pega solo el resumen: admite hasta ${MAX_SUMMARY_LENGTH.toLocaleString("es")} caracteres.`,
  ],
  template: [
    "Esto es el formato sin rellenar",
    "Pegaste el mensaje o la plantilla. Pega la respuesta de tu agente.",
  ],
  missing_header: [
    "No encontramos el formato del resumen",
    "El resumen debe empezar con la línea SOLUTIONS-CARDS 1.",
  ],
  no_faults: [
    "No encontramos fallos completos",
    "Cada fallo necesita DIJE, MEJOR, POR QUÉ y TIPO.",
  ],
};

interface PasteViewProps {
  readonly text: string;
  readonly failure: ParseFailure | null;
  readonly onText: (text: string) => void;
  readonly onRead: () => void;
  readonly onBack: () => void;
}

export function PasteView({
  text,
  failure,
  onText,
  onRead,
  onBack,
}: PasteViewProps) {
  const alertRef = useRef<HTMLDivElement>(null);
  const shown = useRef(failure);

  useEffect(() => {
    if (failure !== null && failure !== shown.current) {
      alertRef.current?.focus();
    }
    shown.current = failure;
  }, [failure]);

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Conversación opcional</div>
        <RouteHeading>
          Pega el <em>resumen.</em>
        </RouteHeading>
        <p className="lead">Después eliges qué fallos quieres practicar.</p>
        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Resumen de tu agente">
        <div className="stack">
          {failure && (
            <div ref={alertRef} className="note alert file" role="alert" tabIndex={-1}>
              <WarnIcon />
              <div>
                <strong>{ERROR_TEXT[failure.error][0]}</strong>
                <p>{ERROR_TEXT[failure.error][1]}</p>
                {failure.missing.length > 0 && (
                  <p>Falta: {failure.missing.join(", ")}.</p>
                )}
                {failure.discarded.length > 0 && (
                  <DiscardedList discarded={failure.discarded} />
                )}
              </div>
            </div>
          )}

          <div>
            <label className={styles.label}>
              Resumen de tu agente
              <textarea
                className={styles.pasteText}
                rows={11}
                value={text}
                onChange={(event) => onText(event.target.value)}
                spellCheck={false}
              />
            </label>
            <p className="small">
              {text.length.toLocaleString("es")} de{" "}
              {MAX_SUMMARY_LENGTH.toLocaleString("es")} caracteres
            </p>
          </div>

          <div className="actions actions-flush">
            <button type="button" className="primary" onClick={onRead}>
              Leer resumen
            </button>
            <button type="button" className="link" onClick={onBack}>
              Volver al mensaje
            </button>
          </div>

          {failure && failure.error !== "empty" && (
            <div className="rule">
              <CopyBox
                label="Pide a tu agente que lo repita"
                value={REPEAT_REQUEST}
                copyLabel="Copiar petición"
              />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
