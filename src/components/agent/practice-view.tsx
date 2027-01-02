"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AGENT_FAULT_TYPE_LABEL,
  compareAgentFaultAnswer,
  comparisonKey,
  extractFaultKeywords,
  getAgentPracticeVisibility,
  matchConfirmedFact,
  type AgentAnswerComparison,
  type AgentContext,
} from "@/lib/agent-handoff";
import {
  MAX_DRAFT_LENGTH,
  evaluateAgentFaultReview,
  formatIntervalDaysEs,
  formatReviewDateEs,
  freshId,
  getSupportLabel,
  listEvaluatedAgentFaults,
  maxSupportLevel,
  type ReviewIntervalDays,
  type ReviewProgressionOutcome,
  type SavedAgentFault,
  type TransitionResult,
} from "@/lib/practice";
import { SUPPORT_LEVELS, type SupportLevelId } from "@/lib/skills";
import { ArrowIcon, IllustrationArt } from "../icons";
import { RouteHeading } from "../route-heading";
import { SupportMeter } from "../support-meter";
import styles from "./agent.module.css";

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function progressionHintEs(
  progression: ReviewProgressionOutcome,
  intervalDays: ReviewIntervalDays,
): string {
  switch (progression) {
    case "advanced":
      return "Avanzó porque respondiste sin pistas en un día natural distinto.";
    case "maintained_max":
      return "Mantienes el intervalo máximo de 7 días. Si necesitas frase completa, vuelve a 1 día.";
    case "reset_full_sentence":
      return "Volvió a 1 día porque abriste la frase completa.";
    case "maintained_keywords":
      return `Se mantiene en ${formatIntervalDaysEs(intervalDays)} porque abriste palabras clave.`;
    case "maintained_same_day":
    case "initial":
      return `Se mantiene en ${formatIntervalDaysEs(intervalDays)} hoy. Si vuelves en otro día sin pistas, avanzará.`;
    default: {
      const _exhaustive: never = progression;
      return _exhaustive;
    }
  }
}

function comparisonHeadingEs(comparison: AgentAnswerComparison): string {
  switch (comparison) {
    case "matches_better":
      return "Coincide con la sugerencia";
    case "matches_said":
      return "Se parece a tu frase anterior";
    case "different":
      return "Compara tu respuesta";
    default: {
      const _exhaustive: never = comparison;
      return _exhaustive;
    }
  }
}

interface SubmittedReview {
  readonly answer: string;
  readonly maxSupportSeen: SupportLevelId;
  readonly comparison: AgentAnswerComparison;
  readonly updatedFault: SavedAgentFault;
}

interface FaultPracticeSessionProps {
  readonly fault: SavedAgentFault;
  readonly context: AgentContext;
  readonly queueIndex: number;
  readonly queueLength: number;
  readonly nextFaultId?: string;
  readonly onRecordReview: (input: {
    readonly faultId: string;
    readonly submissionId: string;
    readonly answer: string;
    readonly maxSupportSeen: SupportLevelId;
  }) => Promise<TransitionResult>;
  readonly onSelectFault: (faultId: string) => void;
  readonly onShowList: () => void;
}

function FaultPracticeSession({
  fault,
  context,
  queueIndex,
  queueLength,
  nextFaultId,
  onRecordReview,
  onSelectFault,
  onShowList,
}: FaultPracticeSessionProps) {
  const [currentSupport, setCurrentSupport] =
    useState<SupportLevelId>("sin-pistas");
  const [maxSupportSeen, setMaxSupportSeen] =
    useState<SupportLevelId>("sin-pistas");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedReview | null>(null);

  const submittingRef = useRef(false);
  const attemptTokenRef = useRef<string | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (submitted !== null) {
      resultHeadingRef.current?.focus();
    }
  }, [submitted]);

  const keywords = useMemo(
    () => extractFaultKeywords(fault.better),
    [fault.better],
  );
  const now = new Date();
  const evaluated = evaluateAgentFaultReview(fault, now);
  const visibility = getAgentPracticeVisibility(
    fault,
    currentSupport,
    submitted !== null,
  );
  const matchedFact = fault.missed
    ? matchConfirmedFact(fault.missed, context.facts)
    : undefined;
  const hasDraft = draft.trim().length > 0;

  function handleChangeSupport(level: SupportLevelId) {
    setCurrentSupport(level);
    setMaxSupportSeen((previous) => maxSupportLevel(previous, level));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasDraft) {
      setError("Escribe tu respuesta en inglés antes de enviarla.");
      return;
    }
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSending(true);
    setError(null);

    attemptTokenRef.current ??= `agent-review-${fault.id}-${Date.now()}-${freshId()}`;
    const submissionId = attemptTokenRef.current;

    let result: TransitionResult;
    try {
      result = await onRecordReview({
        faultId: fault.id,
        submissionId,
        answer: draft,
        maxSupportSeen,
      });
    } catch {
      submittingRef.current = false;
      setSending(false);
      setError("No pudimos guardar tu repaso. Inténtalo de nuevo.");
      return;
    }

    submittingRef.current = false;
    setSending(false);

    if (!result.valid) {
      if (result.reason === "agent_fault_not_found") {
        setError("Este fallo ya no está guardado en este navegador.");
      } else if (result.reason === "storage_busy") {
        setError("Otra pestaña está guardando. Vuelve a enviar.");
      } else if (result.reason === "empty_attempt") {
        setError("Escribe tu respuesta en inglés antes de enviarla.");
      } else {
        setError("No pudimos registrar este repaso. Inténtalo de nuevo.");
      }
      return;
    }

    const updatedFault =
      result.state.agentFaults?.find((item) => item.id === fault.id) ?? fault;
    const trimmedAnswer = draft.trim();
    setSubmitted({
      answer: trimmedAnswer,
      maxSupportSeen,
      comparison: compareAgentFaultAnswer(trimmedAnswer, fault),
      updatedFault,
    });
  }

  function handlePracticeAgain() {
    attemptTokenRef.current = null;
    setCurrentSupport("sin-pistas");
    setMaxSupportSeen("sin-pistas");
    setDraft("");
    setError(null);
    setSubmitted(null);
  }

  const updatedEvaluated =
    submitted !== null
      ? evaluateAgentFaultReview(submitted.updatedFault, now)
      : null;

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">
          Tu agente · según tu agente
          {queueLength > 1 ? ` · ${queueIndex + 1} de ${queueLength}` : ""}
        </div>
        <RouteHeading>
          {fault.type === "pronunciacion" ? (
            <>
              Repasa <em>por escrito.</em>
            </>
          ) : !visibility.showSaid && submitted === null ? (
            <>
              Recuerda la <em>frase.</em>
            </>
          ) : (
            <>
              Reformula la <em>frase.</em>
            </>
          )}
        </RouteHeading>
        <p className="lead">
          Empieza sin pistas y abre la ayuda solo si la necesitas. Tu calendario
          usa los mismos intervalos de 1, 3 y 7 días.
        </p>
        <div className="side">
          <div className="note yellow side-block">
            <strong>
              {fault.type === "pronunciacion"
                ? "Pronunciación, según tu agente"
                : "Práctica escrita · según tu agente"}
            </strong>
            <p className="small">
              {fault.type === "pronunciacion"
                ? "Es una opinión de tu agente, no una medición. Aquí practicas la palabra por escrito y no cuenta como práctica oral."
                : "Solo usa el fallo que elegiste. Nunca crea ni modifica tus hechos ni cuenta como práctica oral."}
            </p>
          </div>
          <div className={`side-block ${styles.sideActions}`}>
            <button type="button" className="link" onClick={onShowList}>
              Ver mis fallos guardados
            </button>
            <Link className="link" href="/progreso">
              Ver en Progreso
            </Link>
          </div>
        </div>
        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Repaso escrito del fallo">
        <div className="stack">
          <div className="note">
            <div className={styles.tags}>
              <span
                className={`tag ${styles.type} ${fault.type === "pronunciacion" ? "standby" : ""}`}
              >
                {AGENT_FAULT_TYPE_LABEL[fault.type]}
              </span>
              <span className="tag">
                Intervalo · {formatIntervalDaysEs(evaluated.intervalDays)}
              </span>
              <span className="tag">Escrito</span>
              {fault.origin === "ejemplo" && (
                <span className="tag">Ejemplo</span>
              )}
            </div>
            {visibility.showSaid ? (
              <p className={styles.line}>
                <span className="small">Antes dijiste (según tu agente)</span>
                <span lang="en" className={styles.said}>
                  {fault.said}
                </span>
              </p>
            ) : (
              submitted === null &&
              currentSupport !== "frase-completa" && (
                <div className={styles.line}>
                  <p className="small">
                    Recuerda la frase de memoria sin pistas. Abrirla para verla
                    contará como ayuda usada.
                  </p>
                  <button
                    type="button"
                    className="link"
                    disabled={sending}
                    onClick={() => handleChangeSupport("frase-completa")}
                  >
                    Ver la frase (cuenta como frase completa)
                  </button>
                </div>
              )
            )}
            {visibility.showReason && (
              <p className={styles.line}>
                <span className="small">Por qué (según tu agente)</span>
                <span>{fault.reason}</span>
              </p>
            )}
            {visibility.showMissed && fault.missed && (
              <p className={`small ${styles.line}`}>
                {matchedFact
                  ? `Faltó mencionar tu hecho confirmado: «${matchedFact.text}»`
                  : `Faltó, según tu agente (no coincide con ningún hecho confirmado): «${fault.missed}»`}
              </p>
            )}
          </div>

          {submitted === null ? (
            <form className="stack" onSubmit={handleSubmit}>
              <div className="between">
                <h2>Tu apoyo</h2>
                <span className="small">{evaluated.statusSummaryEs}</span>
              </div>

              <div className="tabs" role="group" aria-label="Nivel de apoyo">
                {SUPPORT_LEVELS.map((level) => (
                  <button
                    key={level.id}
                    type="button"
                    aria-pressed={currentSupport === level.id}
                    disabled={sending}
                    onClick={() => handleChangeSupport(level.id)}
                  >
                    {level.label}
                  </button>
                ))}
              </div>

              <div
                className={
                  currentSupport === "sin-pistas" ? "prompt empty" : "prompt"
                }
                lang={currentSupport === "sin-pistas" ? "es" : "en"}
                aria-live="polite"
              >
                {visibility.showBetter && fault.better}
                {visibility.showKeywords && keywords.join(" · ")}
                {currentSupport === "sin-pistas" &&
                  "Inténtalo de memoria. Si abres Palabras clave o Frase completa para ver pistas o el motivo, contará como ayuda usada."}
              </div>

              <label className="field-label">
                <b>Tu respuesta en inglés</b>
                <textarea
                  lang="en"
                  rows={3}
                  maxLength={MAX_DRAFT_LENGTH}
                  placeholder="Escribe la frase corregida aquí…"
                  value={draft}
                  readOnly={sending}
                  onChange={(event) => {
                    setError(null);
                    setDraft(event.target.value);
                  }}
                />
              </label>

              {error !== null && (
                <p className="small" role="alert">
                  {error}
                </p>
              )}

              <div className="between">
                <small>
                  Mayor ayuda vista · {getSupportLabel(maxSupportSeen)}
                </small>
                <button
                  type="submit"
                  className="primary"
                  disabled={!hasDraft || sending}
                >
                  {sending ? "Guardando…" : "Revisar respuesta"} <ArrowIcon />
                </button>
              </div>
            </form>
          ) : (
            <div className="stack">
              <div className="stack">
                <h2 ref={resultHeadingRef} tabIndex={-1}>
                  {comparisonHeadingEs(submitted.comparison)}
                </h2>
                <p className="small">
                  Revisión escrita · según tu agente. No asigna notas, no cambia
                  tus hechos y no cuenta como práctica oral.
                </p>
              </div>

              <div className="rule stack">
                <div>
                  <span className="small">Tu respuesta</span>
                  <p lang="en" className="phrase">
                    {submitted.answer}
                  </p>
                </div>
                <div>
                  <span className="small">Referencia · según tu agente</span>
                  <p lang="en" className="phrase">
                    {fault.better}
                  </p>
                </div>
                <div className="between">
                  <span className="small">Mayor ayuda vista</span>
                  <SupportMeter level={submitted.maxSupportSeen} />
                </div>
              </div>

              {updatedEvaluated !== null && (
                <div className="note yellow" role="status">
                  <h3>Próximo repaso · {updatedEvaluated.dayLabel}</h3>
                  <p>
                    Intervalo de{" "}
                    {formatIntervalDaysEs(updatedEvaluated.intervalDays)} (
                    {formatReviewDateEs(submitted.updatedFault.dueDate)}) ·
                    Escrito.{" "}
                    {progressionHintEs(
                      submitted.updatedFault.progression,
                      updatedEvaluated.intervalDays,
                    )}
                  </p>
                </div>
              )}

              <div className="actions actions-flush">
                {nextFaultId !== undefined ? (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => onSelectFault(nextFaultId)}
                  >
                    Siguiente fallo <ArrowIcon />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary"
                    onClick={onShowList}
                  >
                    Ver mis fallos guardados <ArrowIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  onClick={handlePracticeAgain}
                >
                  Volver a practicar esta frase
                </button>
                <Link className="link" href="/progreso">
                  Ver en Progreso
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

interface PracticeAgentViewProps {
  readonly faults: readonly SavedAgentFault[];
  readonly context: AgentContext;
  readonly activeFaultId?: string;
  readonly queueIds: readonly string[];
  readonly onRecordReview: (input: {
    readonly faultId: string;
    readonly submissionId: string;
    readonly answer: string;
    readonly maxSupportSeen: SupportLevelId;
  }) => Promise<TransitionResult>;
  readonly onDeleteFault: (faultId: string) => Promise<TransitionResult>;
  readonly onClearFaults: () => Promise<TransitionResult>;
  readonly onSelectFault: (faultId: string, queue?: readonly string[]) => void;
  readonly onShowList: () => void;
  readonly onPaste: () => void;
  readonly onExample: () => void;
  readonly onBack: () => void;
}

export function PracticeAgentView({
  faults,
  context,
  activeFaultId,
  queueIds,
  onRecordReview,
  onDeleteFault,
  onClearFaults,
  onSelectFault,
  onShowList,
  onPaste,
  onExample,
  onBack,
}: PracticeAgentViewProps) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const now = new Date();
  const evaluated = listEvaluatedAgentFaults(faults, now);
  const dueFaults = evaluated.filter(
    (item) => item.dueState === "overdue" || item.dueState === "due_today",
  );

  const activeFault =
    activeFaultId !== undefined
      ? faults.find((item) => item.id === activeFaultId)
      : undefined;

  if (activeFault !== undefined) {
    const validQueue = queueIds.filter((id) =>
      faults.some((item) => item.id === id),
    );
    const queueIndex = validQueue.indexOf(activeFault.id);
    const nextFaultId =
      queueIndex >= 0 && queueIndex + 1 < validQueue.length
        ? validQueue[queueIndex + 1]
        : undefined;

    return (
      <FaultPracticeSession
        key={activeFault.id}
        fault={activeFault}
        context={context}
        queueIndex={queueIndex >= 0 ? queueIndex : 0}
        queueLength={queueIndex >= 0 ? validQueue.length : 1}
        nextFaultId={nextFaultId}
        onRecordReview={onRecordReview}
        onSelectFault={(id) => onSelectFault(id, validQueue)}
        onShowList={onShowList}
      />
    );
  }

  async function handleDelete(faultId: string) {
    setBusyId(faultId);
    setStatusMessage(null);
    const result = await onDeleteFault(faultId);
    setBusyId(null);
    setStatusMessage(
      result.valid
        ? "Fallo borrado de este navegador."
        : "No pudimos borrar ese fallo. Inténtalo de nuevo.",
    );
  }

  async function handleConfirmClearAll() {
    setBusyId("__all__");
    setStatusMessage(null);
    const result = await onClearFaults();
    setBusyId(null);
    setConfirmClearAll(false);
    setStatusMessage(
      result.valid
        ? "Se borraron todos los fallos guardados de tu agente."
        : "No pudimos borrar los fallos guardados. Inténtalo de nuevo.",
    );
  }

  function handleStartQueue() {
    const targets = dueFaults.length > 0 ? dueFaults : evaluated;
    const ids = targets.map((item) => item.fault.id);
    if (ids[0] !== undefined) {
      onSelectFault(ids[0], ids);
    }
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Tu agente · según tu agente</div>
        <RouteHeading>
          Repasa tus <em>fallos.</em>
        </RouteHeading>
        <p className="lead">
          Práctica escrita con intervalos de 1, 3 y 7 días. Nunca crea ni cambia
          tus hechos ni cuenta como práctica oral.
        </p>
        <div className="side">
          <div className="note side-block" role="note">
            <strong>Guardados solo en este navegador</strong>
            <p className="small">
              No se sincronizan con cuenta. Puedes borrarlos uno a uno, todos
              aquí o junto al resto con «Borrar mis datos».
            </p>
          </div>
          <div className={`side-block ${styles.sideActions}`}>
            <button type="button" className="link" onClick={onPaste}>
              Pegar resumen
            </button>
            <button type="button" className="link" onClick={onBack}>
              Volver al mensaje
            </button>
            <Link className="link" href="/progreso">
              Ver en Progreso
            </Link>
          </div>
        </div>
        <IllustrationArt kind="calendar" />
      </section>

      <section className="sheet" aria-label="Fallos guardados de tu agente">
        <div className="stack">
          {activeFaultId !== undefined && (
            <p className="note" role="status">
              Ese fallo ya no está guardado en este navegador.
            </p>
          )}
          {statusMessage !== null && (
            <p className="note" role="status">
              {statusMessage}
            </p>
          )}

          {evaluated.length === 0 ? (
            <div className="stack">
              <h2>Aún no hay fallos guardados</h2>
              <p>
                Pega un resumen de tu agente o abre el resumen de ejemplo y
                elige los fallos que quieras repasar por escrito.
              </p>
              <div className="actions actions-flush">
                <button type="button" className="primary" onClick={onPaste}>
                  Pegar resumen <ArrowIcon />
                </button>
                <button type="button" className="secondary" onClick={onExample}>
                  Ver un ejemplo
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="between">
                <h2>
                  {plural(evaluated.length, "fallo guardado", "fallos guardados")}
                </h2>
                <span className="small">
                  {dueFaults.length > 0
                    ? `${plural(dueFaults.length, "pendiente hoy", "pendientes hoy")}`
                    : "Al día"}
                </span>
              </div>

              <div className="actions actions-flush">
                <button
                  type="button"
                  className="primary"
                  onClick={handleStartQueue}
                >
                  {dueFaults.length > 0
                    ? `Practicar pendientes (${dueFaults.length})`
                    : "Practicar ahora"}{" "}
                  <ArrowIcon />
                </button>
                <Link className="link" href="/progreso">
                  Ver calendario en Progreso
                </Link>
              </div>

              <ul className={styles.list}>
                {evaluated.map((item) => {
                  const { fault } = item;
                  const sameSaidAndBetter =
                    comparisonKey(fault.said) === comparisonKey(fault.better);
                  const matchedFact = fault.missed
                    ? matchConfirmedFact(fault.missed, context.facts)
                    : undefined;
                  return (
                    <li key={fault.id} className={styles.savedCard}>
                      <div className={styles.tags}>
                        <span
                          className={`tag ${styles.type} ${fault.type === "pronunciacion" ? "standby" : ""}`}
                        >
                          {AGENT_FAULT_TYPE_LABEL[fault.type]}
                        </span>
                        <span
                          className={
                            item.dueState === "overdue" ||
                            item.dueState === "due_today"
                              ? "tag standby"
                              : "tag"
                          }
                        >
                          {item.dayLabel}
                        </span>
                        <span className="tag">
                          Intervalo · {formatIntervalDaysEs(item.intervalDays)}
                        </span>
                        <span className="tag">Escrito</span>
                        {fault.origin === "ejemplo" && (
                          <span className="tag">Ejemplo</span>
                        )}
                      </div>

                      {!sameSaidAndBetter && (
                        <div className={styles.line}>
                          <span className="small">Dije</span>
                          <span lang="en" className={styles.said}>
                            {fault.said}
                          </span>
                        </div>
                      )}
                      <div className={styles.line}>
                        <span className="small">
                          {sameSaidAndBetter
                            ? "Palabra o frase (según tu agente)"
                            : "Mejor (según tu agente)"}
                        </span>
                        <span lang="en" className="phrase">
                          {fault.better}
                        </span>
                      </div>
                      <p>{fault.reason}</p>
                      {fault.missed && (
                        <p className="small">
                          {matchedFact
                            ? `Faltó mencionar tu hecho confirmado: «${matchedFact.text}»`
                            : `Faltó, según tu agente (no coincide con ningún hecho confirmado): «${fault.missed}»`}
                        </p>
                      )}
                      <p className="small">
                        {item.statusSummaryEs} · Próximo:{" "}
                        {formatReviewDateEs(fault.dueDate)} ·{" "}
                        {fault.reviewCount === 0
                          ? "Sin repasar aún"
                          : plural(
                              fault.reviewCount,
                              "repaso escrito",
                              "repasos escritos",
                            )}
                        {fault.lastMaxSupportSeen !== undefined
                          ? ` · Último apoyo: ${getSupportLabel(fault.lastMaxSupportSeen)}`
                          : ""}
                      </p>
                      {fault.type === "pronunciacion" && (
                        <p className="small">
                          Opinión de tu agente, no una medición. No cuenta como
                          práctica oral.
                        </p>
                      )}

                      <div className={styles.savedActions}>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busyId !== null}
                          onClick={() => onSelectFault(fault.id, [fault.id])}
                        >
                          Practicar por escrito
                        </button>
                        <button
                          type="button"
                          className="link"
                          disabled={busyId !== null}
                          aria-label={`Borrar fallo: ${fault.better}`}
                          onClick={() => void handleDelete(fault.id)}
                        >
                          {busyId === fault.id ? "Borrando…" : "Borrar"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="rule stack">
                {confirmClearAll ? (
                  <div
                    className="confirm-panel"
                    role="region"
                    aria-label="Confirmar borrado de fallos de tu agente"
                  >
                    <div>
                      <strong>
                        ¿Borrar todos los fallos guardados de tu agente?
                      </strong>
                      <p className="small">
                        Tus hechos confirmados y tu progreso de habilidades no
                        se tocarán.
                      </p>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="danger"
                        disabled={busyId !== null}
                        onClick={() => void handleConfirmClearAll()}
                      >
                        Sí, borrar fallos
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busyId !== null}
                        onClick={() => setConfirmClearAll(false)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      disabled={busyId !== null}
                      onClick={() => setConfirmClearAll(true)}
                    >
                      Borrar todos los fallos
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
