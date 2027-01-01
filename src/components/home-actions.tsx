"use client";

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

  const hasInProgress =
    hydrated &&
    (isActiveAttemptStep(state.step) ||
      state.step.kind === "revision" ||
      state.step.kind === "proximo-repaso" ||
      state.attempts.length > 0);

  function handleStartGuest() {
    dispatch({ type: "START_GUEST_CASE" });
    router.push("/hechos");
  }

  return (
    <div className="actions">
      <button type="button" className="primary" onClick={handleStartGuest}>
        Probar sin cuenta <ArrowIcon />
      </button>
      {hasInProgress && (
        <Link className="link" href={getRouteForStep(state.step)}>
          Continuar donde lo dejé
        </Link>
      )}
    </div>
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
