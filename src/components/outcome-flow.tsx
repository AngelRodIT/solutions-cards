"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  describeReviewDayLabel,
  formatReviewDateEs,
  resolveAccessibleRoute,
  summarizeAttemptFactVersions,
  type PracticeAttempt,
  type TurnKind,
} from "@/lib/practice";
import { V1_SKILLS, findSkillBySlug } from "@/lib/skills";
import { useStartSkill } from "./cycle-guard";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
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
  const reviewDayLabel = describeReviewDayLabel(
    outcomeStep.nextReview.dueDate,
    now,
  );
  const formattedDate = formatReviewDateEs(outcomeStep.nextReview.dueDate);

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
              Sin cuenta, tu historial y tu próximo repaso permanecen únicamente
              en este navegador.
            </p>
          </div>
        </div>

        <IllustrationArt kind="calendar" />
      </section>

      <section className="sheet" aria-label="Resumen de intentos y próximo repaso">
        <div className="stack">
          {abandonPanel}

          <h2>Tus intentos</h2>
          <div>
            {cycleAttempts.map((attempt) => (
              <div className="attempt" key={attempt.id}>
                <span>
                  <b>{rowTurnLabel(attempt.turnKind)}</b>
                  {attempt.factsVersion !== state.factsVersion && (
                    <span className="tag standby">Hechos anteriores</span>
                  )}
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
            <h3>Próximo repaso · {reviewDayLabel}</h3>
            <p>
              Vuelve el {formattedDate} para repasar «
              {completedSkill?.title ?? outcomeStep.completedSkill}» por
              escrito, empezando con palabras clave o sin pistas.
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
