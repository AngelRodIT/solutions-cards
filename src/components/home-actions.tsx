"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canProceedFromFacts,
  getRouteForStep,
  hasActiveDraft,
  isActiveAttemptStep,
} from "@/lib/practice";
import { V1_SKILLS, type SkillSlug } from "@/lib/skills";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";

export function HomePrimaryActions() {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();
  const [confirmSwitchSample, setConfirmSwitchSample] = useState(false);

  const hasInProgress =
    hydrated &&
    (isActiveAttemptStep(state.step) ||
      state.step.kind === "revision" ||
      state.step.kind === "proximo-repaso" ||
      state.attempts.length > 0);

  function handleUseSampleCv() {
    const result = dispatch({ type: "SWITCH_TO_SAMPLE_CASE" });
    if (result.valid) {
      setConfirmSwitchSample(false);
      router.push("/hechos");
      return;
    }
    if (result.reason === "active_work_exists") {
      setConfirmSwitchSample(true);
    }
  }

  function handleConfirmSwitchSample() {
    const result = dispatch({
      type: "SWITCH_TO_SAMPLE_CASE",
      confirmReplaceWork: true,
    });
    setConfirmSwitchSample(false);
    if (result.valid) {
      router.push("/hechos");
    }
  }

  return (
    <>
      <div className="actions">
        <Link className="primary" href="/objetivo">
          Probar sin cuenta <ArrowIcon />
        </Link>
        <button type="button" className="link" onClick={handleUseSampleCv}>
          Usar un CV de ejemplo
        </button>
        {hasInProgress && (
          <Link className="link" href={getRouteForStep(state.step)}>
            Continuar donde lo dejé
          </Link>
        )}
      </div>

      {confirmSwitchSample && (
        <div
          className="confirm-panel"
          style={{ marginTop: "16px" }}
          role="region"
          aria-label="Confirmar cambio al CV de ejemplo"
        >
          <div>
            <strong>¿Cambiar al CV de ejemplo de Daniela Ríos?</strong>
            <p className="small">
              Ya tienes datos o práctica guardados en este navegador. Si cambias
              al ejemplo, se reemplazará tu preparación actual.
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className="danger"
              onClick={handleConfirmSwitchSample}
            >
              Sí, usar el ejemplo
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmSwitchSample(false)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function HomeSkillsGrid() {
  const router = useRouter();
  const { state, dispatch } = useGuestPractice();

  function handlePickSkill(slug: SkillSlug) {
    if (hasActiveDraft(state)) {
      router.push("/habilidad");
      return;
    }

    if (canProceedFromFacts(state)) {
      const result = dispatch({ type: "SELECT_SKILL", skill: slug });
      if (result.valid) {
        router.push("/practica");
        return;
      }
    }

    if (state.facts.length === 0) {
      router.push("/objetivo");
      return;
    }

    dispatch({ type: "START_GUEST_CASE", preferredSkill: slug });
    router.push("/hechos");
  }

  return (
    <div className="skills">
      {V1_SKILLS.map((skill) => (
        <button
          key={skill.slug}
          type="button"
          className="skill"
          onClick={() => handlePickSkill(skill.slug)}
        >
          <IllustrationArt
            kind={skill.slug === "presentarse" ? "person" : "project"}
            className=""
          />
          <span>
            <strong>{skill.title}</strong>
            <small>{skill.cardHint}</small>
          </span>
          <ArrowIcon />
        </button>
      ))}
    </div>
  );
}
