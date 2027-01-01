"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  evaluateScheduledReview,
  formatElapsedDaysEs,
  formatIntervalDaysEs,
  formatReviewDateEs,
  getSupportLabel,
  resolveAccessibleRoute,
  summarizeAttemptFactVersions,
  summarizeWrittenProgress,
  type EvaluatedReview,
  type NextReviewItem,
  type PracticeAttempt,
  type TurnKind,
} from "@/lib/practice";
import { V1_SKILLS, findSkillBySlug } from "@/lib/skills";
import { useStartSkill } from "./cycle-guard";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import styles from "./progress.module.css";
import { RouteHeading } from "./route-heading";
import { SupportMeter } from "./support-meter";

function rowTurnLabel(turnKind: TurnKind): string {
  switch (turnKind) {
    case "intento":
      return "Primer intento";
    case "reintento":
      return "Reintento";
    case "transferencia":
      return "Pregunta nueva";
    default: {
      const _exhaustive: never = turnKind;
      return _exhaustive;
    }
  }
}

function rowCategoryLabel(turnKind: TurnKind): string {
  return turnKind === "transferencia" ? "Transferencia" : "Práctica inmediata";
}

function describeProgressionReason(
  review: NextReviewItem,
  evaluated: EvaluatedReview,
): string {
  const intervalText = formatIntervalDaysEs(evaluated.intervalDays);

  switch (review.progression) {
    case "advanced":
      return evaluated.intervalDays === 3
        ? "Respondiste la pregunta nueva sin pistas en un día distinto: el intervalo avanzó a 3 días. Si repites sin pistas en otro día, pasará a 7 días."
        : "Respondiste la pregunta nueva sin pistas en un día distinto: el intervalo avanzó al máximo de 7 días.";
    case "maintained_max":
      return "Mantienes el intervalo de 7 días al responder la pregunta nueva sin pistas en otro día.";
    case "maintained_same_day":
      return `Repasaste el mismo día: el intervalo se mantiene en ${intervalText}. Repetir el mismo día no acredita retención en días reales; vuelve en otro día para avanzar.`;
    case "maintained_keywords":
      return `Usaste palabras clave en la pregunta nueva: el intervalo se mantiene en ${intervalText} sin penalizar. Responder sin pistas en otro día lo hará avanzar.`;
    case "reset_full_sentence":
      return "Necesitaste la frase completa en la pregunta nueva: el intervalo vuelve a 1 día para reforzar antes de espaciar más.";
    case "initial":
    case undefined:
      return evaluated.intervalDays === 1
        ? "Primer ciclo completado de esta habilidad: tu próximo repaso queda a 1 día. Si en otro día respondes la pregunta nueva sin pistas, pasará a 3 días."
        : `Intervalo actual de ${intervalText}.`;
    default: {
      const _exhaustive: never = review.progression;
      return _exhaustive;
    }
  }
}

export function OutcomeFlow() {
  const router = useRouter();
  const { hydrated, state } = useGuestPractice();
  const { startSkill, abandonPanel } = useStartSkill();

  const accessibleRoute = resolveAccessibleRoute("/resultado", state);

  useEffect(() => {
    if (hydrated && accessibleRoute !== "/resultado") {
      router.replace(accessibleRoute);
    }
  }, [hydrated, accessibleRoute, router]);

  if (!hydrated) {
    return (
      <div className="layout">
        <section className="intro">
          <div className="kicker">Resultado</div>
          <RouteHeading>Cargando resultado…</RouteHeading>
        </section>
        <section className="sheet">
          <p className="small">Recuperando tus intentos guardados.</p>
        </section>
      </div>
    );
  }

  if (state.step.kind !== "proximo-repaso" || accessibleRoute !== "/resultado") {
    return null;
  }

  const outcomeStep = state.step;
  const completedSkill = findSkillBySlug(outcomeStep.completedSkill);
  const otherSkill =
    V1_SKILLS.find((item) => item.slug !== outcomeStep.completedSkill) ??
    V1_SKILLS[0];

  const attemptById = new Map(
    state.attempts.map((attempt) => [attempt.id, attempt]),
  );
  const cycleAttempts: PracticeAttempt[] = [];
  for (const id of outcomeStep.cycleAttemptIds) {
    const found = attemptById.get(id);
    if (found !== undefined) {
      cycleAttempts.push(found);
    }
  }

  const lastAttempt = cycleAttempts.at(-1);
  const finishedWithoutHints = lastAttempt?.maxSupportSeen === "sin-pistas";
  const now = new Date();
  const evaluated = evaluateScheduledReview(
    outcomeStep.nextReview,
    now,
    state.attempts,
  );
  const formattedDate = formatReviewDateEs(outcomeStep.nextReview.dueDate);
  const skillEvidence = summarizeWrittenProgress(
    state.attempts,
    state.factsVersion,
  ).bySkill[outcomeStep.completedSkill];

  const versions = summarizeAttemptFactVersions(
    cycleAttempts,
    state.factsVersion,
  );

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Resultado · Práctica escrita</div>
        <RouteHeading>
          {finishedWithoutHints ? (
            <>
              Lo escribiste <em>sin pistas.</em>
            </>
          ) : (
            <>
              Respondiste algo <em>nuevo.</em>
            </>
          )}
        </RouteHeading>
        <p className="lead">
          Completaste el recorrido escrito con una pregunta nueva sobre tus
          hechos confirmados.
        </p>

        <div className="side">
          <div className="rule side-block">
            <strong>Guardado en este navegador</strong>
            <p className="small">
              Sin cuenta, tu historial y tus repasos de 1, 3 y 7 días permanecen
              únicamente en este navegador.
            </p>
          </div>
        </div>

        <IllustrationArt kind="calendar" />
      </section>

      <section
        className="sheet"
        aria-label="Resumen de intentos y próximo repaso"
      >
        <div className="stack">
          {abandonPanel}

          <h2>Tus intentos escritos</h2>
          <div>
            {cycleAttempts.map((attempt) => (
              <div className="attempt" key={attempt.id}>
                <span>
                  <b>{rowTurnLabel(attempt.turnKind)}</b>
                  {attempt.factsVersion !== state.factsVersion && (
                    <span className="tag standby">Hechos anteriores</span>
                  )}
                  <span className={`small ${styles.attemptKind}`}>
                    {rowCategoryLabel(attempt.turnKind)}
                  </span>
                </span>
                <SupportMeter level={attempt.maxSupportSeen} />
                <span className="small">Escrito</span>
              </div>
            ))}
          </div>

          {(versions.hasMultipleVersions || versions.hasOutdatedAttempts) && (
            <p className="note small" role="note">
              Tus hechos cambiaron entre estos intentos o después de ellos. No
              los compares como si contaran la misma historia.
            </p>
          )}

          <div className="note yellow">
            <div className="between">
              <h3>Próximo repaso · {evaluated.dayLabel}</h3>
              <span className="tag">
                Intervalo · {formatIntervalDaysEs(evaluated.intervalDays)}
              </span>
            </div>
            <p>
              Vuelve el {formattedDate} para repasar «
              {completedSkill?.title ?? outcomeStep.completedSkill}» por
              escrito,{" "}
              {outcomeStep.nextReview.recommendedSupport === "sin-pistas"
                ? "empezando sin pistas"
                : `empezando con ${getSupportLabel(outcomeStep.nextReview.recommendedSupport).toLowerCase()}`}
              .
            </p>
            <p className="small">
              {describeProgressionReason(outcomeStep.nextReview, evaluated)}
            </p>
          </div>

          <div className="note" role="note">
            <strong>Retención en días reales</strong>
            <p className="small">
              {skillEvidence.retention.status === "comprobada"
                ? `Comprobada en esta habilidad: volviste tras ${formatElapsedDaysEs(skillEvidence.retention.lastGapDays ?? 1)} (${skillEvidence.retention.distinctTransferDays.length} días distintos).`
                : "Hoy comprobaste práctica inmediata y transferencia en una pregunta nueva. La retención en días reales se acredita al volver en otro día natural."}
            </p>
          </div>

          <div className="rule">
            <h3>Práctica oral</h3>
            <p className="small">
              Sin mediciones. La voz aún no está disponible; este resultado
              corresponde únicamente a práctica escrita, sin notas ni niveles de
              idioma.
            </p>
          </div>

          <div className="actions actions-flush">
            <button
              type="button"
              className="primary"
              onClick={() => startSkill(otherSkill.slug)}
            >
              {otherSkill.actionLabel} <ArrowIcon />
            </button>
            <Link className="link" href="/progreso">
              Ver mis repasos
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
