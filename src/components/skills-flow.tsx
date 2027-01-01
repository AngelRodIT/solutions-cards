"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canProceedFromFacts,
  getRouteForStep,
  hasActiveDraft,
  isActiveAttemptStep,
} from "@/lib/practice";
import { V1_SKILLS, findSkillBySlug, type SkillSlug } from "@/lib/skills";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import { RouteHeading } from "./route-heading";

export function SkillsFlow() {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();
  const [pendingSkillSlug, setPendingSkillSlug] = useState<SkillSlug | null>(
    null,
  );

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

  function handleStartSkill(slug: SkillSlug) {
    const result = dispatch({ type: "SELECT_SKILL", skill: slug });
    if (result.valid) {
      router.push("/practica");
      return;
    }
    if (result.reason === "active_draft_exists") {
      setPendingSkillSlug(slug);
      return;
    }
    if (result.reason === "facts_incomplete") {
      router.push("/hechos");
    }
  }

  function handleConfirmDiscardAndStart() {
    if (pendingSkillSlug === null) {
      return;
    }
    const result = dispatch({
      type: "SELECT_SKILL",
      skill: pendingSkillSlug,
      discardActiveDraft: true,
    });
    setPendingSkillSlug(null);
    if (result.valid) {
      router.push("/practica");
    }
  }

  const activeStepSkill =
    isActiveAttemptStep(state.step) || state.step.kind === "revision"
      ? findSkillBySlug(state.step.skill)
      : undefined;

  const pendingSkill =
    pendingSkillSlug !== null ? findSkillBySlug(pendingSkillSlug) : undefined;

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

          {pendingSkill !== undefined && (
            <div
              className="confirm-panel"
              role="region"
              aria-label="Confirmar reemplazo de borrador"
            >
              <div>
                <strong>Tienes un borrador sin enviar</strong>
                <p className="small">
                  Si empiezas «{pendingSkill.title}» ahora, se perderá el
                  borrador que escribiste en «
                  {activeStepSkill?.title ?? "tu práctica actual"}».
                </p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="danger"
                  onClick={handleConfirmDiscardAndStart}
                >
                  Descartar borrador y empezar
                </button>
                <Link className="secondary" href="/practica">
                  Seguir con mi borrador
                </Link>
                <button
                  type="button"
                  className="link"
                  onClick={() => setPendingSkillSlug(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <div>
            {V1_SKILLS.map((skill, index) => (
              <div
                key={skill.slug}
                className={index === 0 ? "stack" : "stack skill-divider"}
              >
                <h2>{skill.title}</h2>
                <p className="phrase" lang="en">
                  {skill.promptEn}
                </p>
                <p className="small">{skill.shortSummary}</p>
                <div>
                  <button
                    type="button"
                    className={
                      skill.slug === "explicar-proyecto"
                        ? "primary"
                        : "secondary"
                    }
                    onClick={() => handleStartSkill(skill.slug)}
                  >
                    {skill.actionLabel}
                    {skill.slug === "explicar-proyecto" && <ArrowIcon />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
