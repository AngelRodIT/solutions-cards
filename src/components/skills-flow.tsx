"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canProceedFromFacts,
  evaluateScheduledReview,
  formatIntervalDaysEs,
  getRouteForStep,
  hasActiveDraft,
  isActiveAttemptStep,
} from "@/lib/practice";
import { V1_SKILLS, findSkillBySlug } from "@/lib/skills";
import { useStartSkill } from "./cycle-guard";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import styles from "./progress.module.css";
import { RouteHeading } from "./route-heading";

export function SkillsFlow() {
  const router = useRouter();
  const { hydrated, state } = useGuestPractice();
  const { startSkill, abandonPanel } = useStartSkill();

  const factsReady = canProceedFromFacts(state);
  const draftInProgress = hydrated && hasActiveDraft(state);

  useEffect(() => {
    if (hydrated && !factsReady) {
      router.replace("/hechos");
    }
  }, [hydrated, factsReady, router]);

  if (hydrated && !factsReady) {
    return null;
  }

  const activeStepSkill =
    isActiveAttemptStep(state.step) || state.step.kind === "revision"
      ? findSkillBySlug(state.step.skill)
      : undefined;

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">
          {state.targetRole ||
            (state.caseId === "daniela-rios"
              ? "Caso de ejemplo"
              : "Tu preparación")}
        </div>
        <RouteHeading>
          ¿Qué quieres <em>contar?</em>
        </RouteHeading>
        <p className="lead">
          Las dos prácticas usan únicamente tus hechos confirmados y guardan
          todo como práctica escrita.
        </p>

        <div className="side">
          {state.vacancyText.trim().length > state.targetRole.length && (
            <details>
              <summary>Ver vacante completa</summary>
              <div className="note pre small">{state.vacancyText}</div>
            </details>
          )}
          <div className="note yellow side-block">
            <strong>La voz aún no está disponible</strong>
            <p className="small">
              Puedes completar ambas habilidades por texto con revisión de
              ejemplo.
            </p>
          </div>
        </div>

        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Habilidades disponibles">
        <div className="stack">
          {hydrated && activeStepSkill !== undefined && (
            <div className="note">
              <strong>Práctica en curso: {activeStepSkill.title}</strong>
              <p className="small">
                {draftInProgress
                  ? "Tienes un borrador sin enviar guardado en este navegador."
                  : "Tu avance actual sigue guardado en este navegador."}
              </p>
              <div
                className="actions actions-flush"
                style={{ marginTop: "12px" }}
              >
                <Link className="secondary" href={getRouteForStep(state.step)}>
                  Continuar práctica actual
                </Link>
              </div>
            </div>
          )}

          {abandonPanel}

          <div>
            {V1_SKILLS.map((skill, index) => {
              const review = hydrated ? state.nextReviews[skill.slug] : undefined;
              const evaluated =
                review !== undefined
                  ? evaluateScheduledReview(review, new Date(), state.attempts)
                  : null;
              return (
                <div
                  key={skill.slug}
                  className={index === 0 ? "stack" : "stack skill-divider"}
                >
                  <h2>{skill.title}</h2>
                  <p className="phrase" lang="en">
                    {skill.promptEn}
                  </p>
                  <p className="small">{skill.shortSummary}</p>
                  {evaluated !== null && (
                    <div className={styles.skillReviewHint}>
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
                      <span className="small">
                        {evaluated.statusSummaryEs} · Intervalo de{" "}
                        {formatIntervalDaysEs(evaluated.intervalDays)} · Escrito
                      </span>
                    </div>
                  )}
                  <div>
                    <button
                      type="button"
                      className={
                        skill.slug === "explicar-proyecto"
                          ? "primary"
                          : "secondary"
                      }
                      onClick={() => startSkill(skill.slug)}
                    >
                      {skill.actionLabel}
                      {skill.slug === "explicar-proyecto" && <ArrowIcon />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
