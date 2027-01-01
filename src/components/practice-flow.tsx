"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MAX_DRAFT_LENGTH,
  getSupportLabel,
  isActiveAttemptStep,
  resolveAccessibleRoute,
  type TurnKind,
} from "@/lib/practice";
import {
  SUPPORT_LEVELS,
  findSkillBySlug,
  type SupportLevelId,
} from "@/lib/skills";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import { RouteHeading } from "./route-heading";

function turnLabel(turnKind: TurnKind): string {
  switch (turnKind) {
    case "intento":
      return "Intento 1";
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

export function PracticeFlow() {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();
  const submittingTurnRef = useRef<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const accessibleRoute = resolveAccessibleRoute("/practica", state);

  useEffect(() => {
    if (hydrated && accessibleRoute !== "/practica") {
      router.replace(accessibleRoute);
    }
  }, [hydrated, accessibleRoute, router]);

  if (!hydrated) {
    return (
      <div className="layout">
        <section className="intro">
          <div className="kicker">Práctica escrita</div>
          <RouteHeading>Cargando tu práctica…</RouteHeading>
        </section>
        <section className="sheet">
          <p className="small">
            Recuperando tu sesión guardada en este navegador.
          </p>
        </section>
      </div>
    );
  }

  if (!isActiveAttemptStep(state.step) || accessibleRoute !== "/practica") {
    return null;
  }

  const activeStep = state.step;
  const skill = findSkillBySlug(activeStep.skill);
  const hasDraft = activeStep.draft.trim().length > 0;
  const maxSupportLabel = getSupportLabel(activeStep.maxSupportSeen);
  const hasEnglishSentence = activeStep.question.fullSentenceEn.length > 0;
  const hasEnglishKeywords = activeStep.question.keywordsEn.length > 0;
  const untranslatedFacts = activeStep.question.untranslatedFacts;

  const isUnavailableHint =
    (activeStep.currentSupport === "frase-completa" && !hasEnglishSentence) ||
    (activeStep.currentSupport === "palabras-clave" && !hasEnglishKeywords);

  function handleChangeSupport(level: SupportLevelId) {
    dispatch({ type: "CHANGE_SUPPORT", level });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasDraft) {
      setSubmitError("Escribe tu respuesta en inglés antes de enviarla.");
      return;
    }
    if (submittingTurnRef.current === activeStep.turnId) {
      return;
    }
    submittingTurnRef.current = activeStep.turnId;

    const result = dispatch({
      type: "SUBMIT_ATTEMPT",
      submissionId: activeStep.turnId,
    });

    if (result.valid) {
      router.push("/revision");
      return;
    }

    submittingTurnRef.current = null;
    if (
      result.reason === "stale_question" ||
      result.reason === "facts_incomplete"
    ) {
      router.replace("/hechos");
    } else if (result.reason === "empty_attempt") {
      setSubmitError("Escribe tu respuesta en inglés antes de enviarla.");
    }
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">
          {skill?.title ?? activeStep.skill} · {turnLabel(activeStep.kind)}
        </div>
        <RouteHeading lang="en">{activeStep.question.promptEn}</RouteHeading>
        <p className="lead">{activeStep.question.promptEs}</p>

        <div className="side">
          <div className="note yellow side-block">
            <strong>La voz aún no está disponible</strong>
            <p className="small">
              Puedes completar todo por escrito. Tu avance se guarda como
              práctica escrita.
            </p>
          </div>
        </div>

        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Ficha de práctica escrita">
        <form className="stack" onSubmit={handleSubmit}>
          <div className="between">
            <h2>Tu apoyo</h2>
            <Link className="link" href="/hechos">
              Ver hechos
            </Link>
          </div>

          <div className="tabs" role="group" aria-label="Nivel de apoyo">
            {SUPPORT_LEVELS.map((level) => (
              <button
                key={level.id}
                type="button"
                aria-pressed={activeStep.currentSupport === level.id}
                onClick={() => handleChangeSupport(level.id)}
              >
                {level.label}
              </button>
            ))}
          </div>

          <div
            className={
              activeStep.currentSupport === "sin-pistas" || isUnavailableHint
                ? "prompt empty"
                : "prompt"
            }
            lang={
              activeStep.currentSupport === "sin-pistas" || isUnavailableHint
                ? "es"
                : "en"
            }
            aria-live="polite"
          >
            {activeStep.currentSupport === "frase-completa" &&
              hasEnglishSentence &&
              activeStep.question.fullSentenceEn}
            {activeStep.currentSupport === "palabras-clave" &&
              hasEnglishKeywords &&
              activeStep.question.keywordsEn.join(" · ")}
            {activeStep.currentSupport === "sin-pistas" &&
              (hasEnglishSentence || hasEnglishKeywords
                ? "Inténtalo de memoria. Puedes volver a ver las pistas."
                : "Inténtalo de memoria con tus propias palabras.")}
            {isUnavailableHint && (
              <div className="stack" style={{ gap: "12px" }}>
                <p>
                  El tutor de ejemplo no redacta frases ni pistas en inglés para
                  hechos propios o editados. Puedes responder sin pistas con tus
                  propias palabras.
                </p>
                <div className="row" style={{ justifyContent: "center" }}>
                  <Link className="secondary" href="/hechos">
                    Volver a Hechos
                  </Link>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => handleChangeSupport("sin-pistas")}
                  >
                    Continuar sin pistas
                  </button>
                </div>
              </div>
            )}
          </div>

          {untranslatedFacts.length > 0 && (
            <div className="note" role="note">
              <strong>
                {hasEnglishSentence
                  ? "Hecho fuera de las pistas de ejemplo"
                  : "Tutor de ejemplo sin frases en inglés para estos hechos"}
              </strong>
              <p className="small">
                El tutor de ejemplo aún no redacta frases en inglés para:{" "}
                {untranslatedFacts.map((fact) => `«${fact}»`).join(", ")}.
                {hasEnglishSentence
                  ? " Puedes incluirlo con tus propias palabras en tu respuesta."
                  : " Puedes volver a Hechos o responder sin pistas con tus palabras."}
              </p>
              {!hasEnglishSentence &&
                activeStep.currentSupport === "sin-pistas" && (
                  <div className="row">
                    <Link className="link" href="/hechos">
                      Volver a Hechos
                    </Link>
                  </div>
                )}
            </div>
          )}

          <label className="field-label">
            <b>Tu respuesta en inglés</b>
            <textarea
              lang="en"
              rows={3}
              maxLength={MAX_DRAFT_LENGTH}
              placeholder="Escribe tu respuesta aquí…"
              value={activeStep.draft}
              onChange={(event) => {
                setSubmitError(null);
                dispatch({
                  type: "UPDATE_DRAFT",
                  draft: event.target.value,
                });
              }}
            />
          </label>

          {submitError !== null && (
            <p className="small" role="alert">
              {submitError}
            </p>
          )}

          <div className="between">
            <small>Mayor ayuda vista · {maxSupportLabel}</small>
            <button type="submit" className="primary" disabled={!hasDraft}>
              Revisar respuesta <ArrowIcon />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
