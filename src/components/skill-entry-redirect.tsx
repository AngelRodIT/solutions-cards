"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { canProceedFromFacts, hasUnfinishedCycle } from "@/lib/practice";
import type { SkillSlug } from "@/lib/skills";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon } from "./icons";
import { RouteHeading } from "./route-heading";

interface SkillEntryRedirectProps {
  readonly slug: SkillSlug;
  readonly title: string;
  readonly summary: string;
}

export function SkillEntryRedirect({
  slug,
  title,
  summary,
}: SkillEntryRedirectProps) {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();
  const handledRef = useRef(false);

  useEffect(() => {
    if (!hydrated || handledRef.current) {
      return;
    }
    handledRef.current = true;

    async function enter() {
      if (hasUnfinishedCycle(state)) {
        router.replace("/habilidad");
        return;
      }

      if (canProceedFromFacts(state)) {
        const result = await dispatch({ type: "SELECT_SKILL", skill: slug });
        if (result.valid) {
          router.replace("/practica");
          return;
        }
      }

      if (state.facts.length === 0) {
        router.replace("/objetivo");
        return;
      }

      await dispatch({ type: "START_GUEST_CASE", preferredSkill: slug });
      router.replace("/hechos");
    }

    void enter();
  }, [hydrated, state, slug, dispatch, router]);

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Abriendo habilidad</div>
        <RouteHeading>{title}</RouteHeading>
        <p className="lead">{summary}</p>
      </section>
      <section className="sheet">
        <div className="stack">
          <p>Preparando tu práctica escrita…</p>
          <div className="actions actions-flush">
            <Link className="primary" href="/hechos">
              Ir a revisar hechos <ArrowIcon />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
