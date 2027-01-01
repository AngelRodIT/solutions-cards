"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canProceedFromFacts,
  getRouteForStep,
  getUnfinishedCycleInfo,
  isActiveAttemptStep,
} from "@/lib/practice";
import { V1_SKILLS, type SkillSlug } from "@/lib/skills";
import { ConfirmPanel, useStartSkill } from "./cycle-guard";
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

  const cycle = getUnfinishedCycleInfo(state);

  async function handleUseSampleCv() {
    const result = await dispatch({ type: "SWITCH_TO_SAMPLE_CASE" });
    if (result.valid) {
      setConfirmSwitchSample(false);
      router.push("/hechos");
      return;
    }
    if (result.reason === "active_work_exists") {
      setConfirmSwitchSample(true);
    }
  }

  async function handleConfirmSwitchSample() {
    const result = await dispatch({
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
        <button type="button" className="link" onClick={() => void handleUseSampleCv()}>
          Usar un CV de ejemplo
        </button>
        {hasInProgress && (
          <Link className="link" href={getRouteForStep(state.step)}>
            Continuar donde lo dejé
          </Link>
        )}
      </div>

      {confirmSwitchSample && (
        <div style={{ marginTop: "16px" }}>
          <ConfirmPanel
            title="¿Cambiar al CV de ejemplo de Daniela Ríos?"
            confirmLabel="Sí, usar el ejemplo"
            onConfirm={() => void handleConfirmSwitchSample()}
            onCancel={() => setConfirmSwitchSample(false)}
          >
            Ya tienes datos o práctica guardados en este navegador. Si cambias
            al ejemplo, se reemplazará tu preparación actual.
            {cycle !== null && ` ${cycle.pendingSummaryEs}`}
          </ConfirmPanel>
        </div>
      )}
    </>
  );
}

export function HomeSkillsGrid() {
  const router = useRouter();
  const { state, dispatch } = useGuestPractice();
  const { startSkill, abandonPanel } = useStartSkill();

  async function handlePickSkill(slug: SkillSlug) {
    if (canProceedFromFacts(state)) {
      startSkill(slug);
      return;
    }

    if (state.facts.length === 0) {
      router.push("/objetivo");
      return;
    }

    await dispatch({ type: "START_GUEST_CASE", preferredSkill: slug });
    router.push("/hechos");
  }

  return (
    <>
      {abandonPanel}
      <div className="skills">
      {V1_SKILLS.map((skill) => (
        <button
          key={skill.slug}
          type="button"
          className="skill"
          onClick={() => void handlePickSkill(skill.slug)}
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
    </>
  );
}
