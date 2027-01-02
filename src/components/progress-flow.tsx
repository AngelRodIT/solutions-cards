"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AGENT_FAULT_TYPE_LABEL } from "@/lib/agent-handoff";
import {
  canProceedFromFacts,
  formatElapsedDaysEs,
  formatIntervalDaysEs,
  formatReviewDateEs,
  formatReviewDateShortEs,
  getSupportLabel,
  isValidIsoCalendarDate,
  listEvaluatedAgentFaults,
  listEvaluatedReviews,
  summarizeAttemptFactVersions,
  summarizeWrittenProgress,
  type EvaluatedAgentFaultReview,
  type EvaluatedReview,
  type PracticeAttempt,
  type TurnKind,
} from "@/lib/practice";
import { findSkillBySlug, type SkillSlug } from "@/lib/skills";
import { useStartSkill } from "./cycle-guard";
import { DeleteDataControl } from "./delete-data-control";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import styles from "./progress.module.css";
import { RouteHeading } from "./route-heading";
import { SupportMeter } from "./support-meter";

function shortTurnLabel(turnKind: TurnKind): string {
  switch (turnKind) {
    case "intento":
      return "Intento 1 · práctica inmediata";
    case "reintento":
      return "Reintento · práctica inmediata";
    case "transferencia":
      return "Pregunta nueva · transferencia";
    default: {
      const _exhaustive: never = turnKind;
      return _exhaustive;
    }
  }
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function formatAttemptDate(attempt: PracticeAttempt): string {
  if (isValidIsoCalendarDate(attempt.practiceDay)) {
    return formatReviewDateShortEs(attempt.practiceDay);
  }
  const utcDay = attempt.createdAt.slice(0, 10);
  return isValidIsoCalendarDate(utcDay) ? formatReviewDateShortEs(utcDay) : "";
}

function nextIntervalHintEs(evaluated: EvaluatedReview): string {
  if (evaluated.nextMilestoneDays === 3) {
    return "Si en otro día respondes la pregunta nueva sin pistas, pasará a 3 días.";
  }
  if (evaluated.nextMilestoneDays === 7) {
    return "Si en otro día respondes la pregunta nueva sin pistas, pasará a 7 días.";
  }
  return "Intervalo máximo de 7 días alcanzado. Si necesitas frase completa, vuelve a 1 día.";
}

function renderHeading(
  hasProgress: boolean,
  earliestDue:
    | Pick<EvaluatedReview, "dueState" | "daysUntilDue">
    | undefined,
) {
  if (!hasProgress) {
    return (
      <>
        Aún no hay <em>repasos.</em>
      </>
    );
  }
  if (earliestDue === undefined) {
    return (
      <>
        Tu avance <em>escrito.</em>
      </>
    );
  }
  if (
    earliestDue.dueState === "overdue" ||
    earliestDue.dueState === "due_today"
  ) {
    return (
      <>
        Repasa <em>hoy.</em>
      </>
    );
  }
  if (earliestDue.dueState === "due_tomorrow") {
    return (
      <>
        Vuelve <em>mañana.</em>
      </>
    );
  }
  return (
    <>
      Vuelve en <em>{formatElapsedDaysEs(earliestDue.daysUntilDue)}.</em>
    </>
  );
}

function AttemptRow({
  attempt,
  currentFactsVersion,
}: {
  readonly attempt: PracticeAttempt;
  readonly currentFactsVersion: number;
}) {
  const skill = findSkillBySlug(attempt.skill);
  const dateLabel = formatAttemptDate(attempt);

  return (
    <div className="attempt">
      <span>
        {dateLabel.length > 0 && (
          <span className={styles.attemptDate}>{dateLabel}</span>
        )}
        <b>{skill?.title ?? attempt.skill}</b>
        {attempt.factsVersion !== currentFactsVersion && (
          <span className="tag standby">Hechos anteriores</span>
        )}
        <span className={`small ${styles.attemptKind}`}>
          {shortTurnLabel(attempt.turnKind)}
        </span>
      </span>
      <SupportMeter level={attempt.maxSupportSeen} />
      <span className="small">Escrito</span>
    </div>
  );
}

export function ProgressFlow() {
  const router = useRouter();
  const { hydrated, state, deletedNotice, dispatch } = useGuestPractice();
  const { startSkill, abandonPanel } = useStartSkill();
  const [deletingFaultId, setDeletingFaultId] = useState<string | null>(null);

  const now = new Date();
  const evaluatedReviews = hydrated
    ? listEvaluatedReviews(state.nextReviews, now)
    : [];
  const primaryReview = evaluatedReviews[0];
  const secondaryReviews = evaluatedReviews.slice(1);
  const evaluatedAgentFaults: readonly EvaluatedAgentFaultReview[] = hydrated
    ? listEvaluatedAgentFaults(state.agentFaults, now)
    : [];
  const primaryAgentFault = evaluatedAgentFaults[0];
  const earliestDue =
    primaryReview !== undefined && primaryAgentFault !== undefined
      ? primaryReview.review.dueDate <= primaryAgentFault.fault.dueDate
        ? primaryReview
        : primaryAgentFault
      : (primaryReview ?? primaryAgentFault);

  const writtenAttempts = [...state.attempts].reverse();
  const recentAttempts = writtenAttempts.slice(0, 6);
  const olderAttempts = writtenAttempts.slice(6);

  const hasProgress =
    hydrated &&
    (writtenAttempts.length > 0 ||
      evaluatedReviews.length > 0 ||
      evaluatedAgentFaults.length > 0);
  const progress = summarizeWrittenProgress(state.attempts, state.factsVersion);
  const versions = summarizeAttemptFactVersions(
    state.attempts,
    state.factsVersion,
  );

  function handlePracticeSkill(skill: SkillSlug) {
    if (!canProceedFromFacts(state)) {
      router.push("/hechos");
      return;
    }
    startSkill(skill);
  }

  async function handleDeleteAgentFault(faultId: string) {
    setDeletingFaultId(faultId);
    await dispatch({ type: "DELETE_AGENT_FAULT", faultId });
    setDeletingFaultId(null);
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Progreso · Sin cuenta</div>
        <RouteHeading>{renderHeading(hasProgress, earliestDue)}</RouteHeading>
        <p className="lead">
          {!hasProgress
            ? "Termina una práctica escrita y calcularemos tus repasos de 1, 3 y 7 días al abrir o cerrar cada sesión."
            : "Repasa dentro de 1, 3 y 7 días. El calendario se calcula al abrir o terminar cada sesión, sin tareas programadas."}
        </p>

        <IllustrationArt kind="calendar" />
      </section>

      <section className="sheet" aria-label="Repasos y práctica escrita">
        <div className="stack">
          {hydrated && deletedNotice && (
            <div className="note" role="status">
              <strong>Datos locales borrados</strong>
              <p className="small">
                Se eliminó tu avance anterior de este navegador.
              </p>
            </div>
          )}

          {abandonPanel}

          {!hasProgress ? (
            <>
              <h2>Empieza por aquí</h2>
              <p>
                {state.caseId === "daniela-rios"
                  ? `Confirma los hechos del caso ficticio de ${state.personName} y completa una práctica por escrito.`
                  : "Sube tu CV en PDF o responde sin CV, confirma tus hechos y completa una práctica por escrito."}
              </p>
              <div className="actions actions-flush">
                <Link
                  className="primary"
                  href={
                    canProceedFromFacts(state)
                      ? "/habilidad"
                      : state.facts.length > 0
                        ? "/hechos"
                        : "/objetivo"
                  }
                >
                  {canProceedFromFacts(state)
                    ? "Elegir qué practicar"
                    : state.facts.length > 0
                      ? "Revisar hechos"
                      : "Subir CV o puesto"}{" "}
                  <ArrowIcon />
                </Link>
                <Link className="link" href="/agente">
                  Traer fallos de tu agente
                </Link>
              </div>
              <div className="rule">
                <h3>Práctica escrita</h3>
                <p className="small">Sin intentos todavía.</p>
              </div>
              <div className="rule">
                <h3>Práctica oral</h3>
                <p className="small">
                  Sin mediciones. La voz aún no está disponible; puedes
                  completar todo el recorrido por escrito.
                </p>
              </div>
            </>
          ) : (
            <>
              <h2>Próximos repasos</h2>
              {primaryReview !== undefined ? (
                <div className="stack">
                  <div className="note yellow">
                    <div className="between">
                      <h3>
                        {findSkillBySlug(primaryReview.review.skill)?.title ??
                          primaryReview.review.skill}
                      </h3>
                      <b>{primaryReview.dayLabel}</b>
                    </div>
                    <div className={styles.reviewMeta}>
                      <span className="tag">
                        Intervalo · {formatIntervalDaysEs(primaryReview.intervalDays)}
                      </span>
                      <span className="tag">
                        Apoyo sugerido ·{" "}
                        {getSupportLabel(primaryReview.review.recommendedSupport)}
                      </span>
                      <span className="tag">Escrito</span>
                    </div>
                    <p>
                      {primaryReview.statusSummaryEs} · Fecha programada:{" "}
                      {formatReviewDateEs(primaryReview.review.dueDate)}.{" "}
                      {nextIntervalHintEs(primaryReview)}
                    </p>
                    {primaryReview.review.factsVersion !== state.factsVersion && (
                      <p className="small">
                        Tus hechos cambiaron desde esa práctica. Al repasar
                        empezarás con la ayuda actualizada.
                      </p>
                    )}
                    <div className="actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() =>
                          handlePracticeSkill(primaryReview.review.skill)
                        }
                      >
                        Practicar ahora <ArrowIcon />
                      </button>
                    </div>
                  </div>

                  {secondaryReviews.map((evaluated) => {
                    const skill = findSkillBySlug(evaluated.review.skill);
                    return (
                      <div
                        className={styles.reviewRow}
                        key={evaluated.review.skill}
                      >
                        <div className={styles.reviewRowInfo}>
                          <div className="between">
                            <b>{evaluated.dayLabel}</b>
                            <span>{skill?.title ?? evaluated.review.skill}</span>
                          </div>
                          <p className="small">
                            {evaluated.statusSummaryEs} · Intervalo de{" "}
                            {formatIntervalDaysEs(evaluated.intervalDays)} ·
                            Apoyo sugerido:{" "}
                            {getSupportLabel(evaluated.review.recommendedSupport)}{" "}
                            · Escrito
                          </p>
                          {evaluated.review.factsVersion !==
                            state.factsVersion && (
                            <p className="small">
                              Tus hechos cambiaron desde esa práctica.
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() =>
                            handlePracticeSkill(evaluated.review.skill)
                          }
                        >
                          Practicar ahora
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="small">
                  Termina los tres pasos de una habilidad para programar tu
                  próximo repaso de 1, 3 o 7 días.
                </p>
              )}

              {evaluatedAgentFaults.length > 0 && (
                <div className="rule stack" aria-label="Fallos de tu agente">
                  <div className="between">
                    <h2>Fallos de tu agente</h2>
                    <span className="small">
                      {plural(
                        evaluatedAgentFaults.length,
                        "fallo guardado",
                        "fallos guardados",
                      )}
                    </span>
                  </div>
                  <p className="small">
                    Repasos por escrito según tu agente (1, 3 y 7 días). Nunca
                    crean ni cambian tus hechos ni cuentan como práctica oral.
                  </p>
                  <div>
                    {evaluatedAgentFaults.map((evaluated) => {
                      const { fault } = evaluated;
                      return (
                        <div className={styles.reviewRow} key={fault.id}>
                          <div className={styles.reviewRowInfo}>
                            <div className={styles.agentFaultTags}>
                              <span
                                className={
                                  fault.type === "pronunciacion"
                                    ? "tag standby"
                                    : "tag"
                                }
                              >
                                {AGENT_FAULT_TYPE_LABEL[fault.type]}
                              </span>
                              <span
                                className={
                                  evaluated.dueState === "overdue" ||
                                  evaluated.dueState === "due_today"
                                    ? "tag standby"
                                    : "tag"
                                }
                              >
                                {evaluated.dayLabel}
                              </span>
                              {fault.origin === "ejemplo" && (
                                <span className="tag">Ejemplo</span>
                              )}
                            </div>
                            <span lang="en" className="phrase">
                              {fault.better}
                            </span>
                            <p className="small">
                              {evaluated.statusSummaryEs} · Intervalo de{" "}
                              {formatIntervalDaysEs(evaluated.intervalDays)} ·{" "}
                              {formatReviewDateEs(fault.dueDate)} · Escrito
                            </p>
                            {fault.type === "pronunciacion" && (
                              <p className="small">
                                Opinión según tu agente, no una medición. No
                                cuenta como práctica oral.
                              </p>
                            )}
                          </div>
                          <div className={styles.agentFaultActions}>
                            <Link
                              className="secondary"
                              href={`/agente#repasar=${encodeURIComponent(fault.id)}`}
                            >
                              Repasar por escrito
                            </Link>
                            <button
                              type="button"
                              className="link"
                              disabled={deletingFaultId === fault.id}
                              aria-label={`Borrar fallo: ${fault.better}`}
                              onClick={() =>
                                void handleDeleteAgentFault(fault.id)
                              }
                            >
                              {deletingFaultId === fault.id
                                ? "Borrando…"
                                : "Borrar"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="actions actions-flush">
                    <Link className="link" href="/agente#repasar">
                      Gestionar fallos de tu agente
                    </Link>
                  </div>
                </div>
              )}

              <div className="rule stack">
                <div className="between">
                  <h2>Práctica escrita</h2>
                  <span className="good">
                    {plural(progress.totalAttempts, "intento", "intentos")}
                  </span>
                </div>

                <div
                  className={styles.evidenceGrid}
                  aria-label="Evidencia escrita separada por tipo"
                >
                  <div className={styles.evidenceCard}>
                    <span className={styles.evidenceLabel}>
                      Práctica inmediata
                    </span>
                    <strong className={styles.evidenceValue}>
                      {plural(progress.immediateCount, "intento", "intentos")}
                    </strong>
                    <p className="small">
                      Primer intento y reintento sobre la misma pregunta en
                      modalidad escrita.
                    </p>
                  </div>

                  <div className={styles.evidenceCard}>
                    <span className={styles.evidenceLabel}>Transferencia</span>
                    <strong className={styles.evidenceValue}>
                      {plural(
                        progress.transferCount,
                        "pregunta nueva",
                        "preguntas nuevas",
                      )}
                    </strong>
                    <p className="small">
                      Intención distinta con tus mismos hechos confirmados.
                    </p>
                  </div>

                  <div className={styles.evidenceCard}>
                    <span className={styles.evidenceLabel}>
                      Retención en días reales
                    </span>
                    <strong className={styles.evidenceValue}>
                      {progress.retention.status === "comprobada"
                        ? plural(
                            progress.retention.returnDaysCount,
                            "retorno en día distinto",
                            "retornos en días distintos",
                          )
                        : "Sin comprobar todavía"}
                    </strong>
                    <p className="small">
                      {progress.retention.status === "comprobada"
                        ? `Último retorno tras ${formatElapsedDaysEs(progress.retention.lastGapDays ?? 1)}${progress.retention.latestSupport !== null ? ` · ${getSupportLabel(progress.retention.latestSupport)}` : ""}.`
                        : progress.sameDayRepeatCount > 0
                          ? "Repetir el mismo día cuenta como práctica inmediata, no como retención tras días reales."
                          : "Se comprueba al volver en otro día natural."}
                    </p>
                  </div>
                </div>

                <div>
                  {recentAttempts.map((attempt) => (
                    <AttemptRow
                      key={attempt.id}
                      attempt={attempt}
                      currentFactsVersion={state.factsVersion}
                    />
                  ))}
                </div>

                {olderAttempts.length > 0 && (
                  <details>
                    <summary>
                      Ver {plural(olderAttempts.length, "intento anterior", "intentos anteriores")}
                    </summary>
                    <div>
                      {olderAttempts.map((attempt) => (
                        <AttemptRow
                          key={attempt.id}
                          attempt={attempt}
                          currentFactsVersion={state.factsVersion}
                        />
                      ))}
                    </div>
                  </details>
                )}

                {versions.hasOutdatedAttempts && (
                  <p className="note small" role="note">
                    Los intentos con «Hechos anteriores» usaron otra versión de
                    tus hechos y no son comparables con los nuevos.
                  </p>
                )}
              </div>

              <div className="rule">
                <h3>Práctica oral</h3>
                <p className="small">
                  Sin mediciones. La voz aún no está disponible. Esta fase
                  registra únicamente práctica escrita y no asigna notas ni
                  niveles de idioma.
                </p>
              </div>
            </>
          )}

          <div className="rule stack">
            <div>
              <h3>Datos en este navegador</h3>
              <p className="small">
                Sin cuenta, tus hechos editados, borradores, intentos, próximos
                repasos y fallos de tu agente se guardan solo aquí (sin
                sincronización con cuenta). Puedes borrarlos cuando quieras.
              </p>
            </div>
            <DeleteDataControl variant="inline" />
          </div>
        </div>
      </section>
    </div>
  );
}
