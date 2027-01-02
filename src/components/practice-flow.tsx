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
import { TemplateLine } from "./template-line";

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
  const [sending, setSending] = useState(false);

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
  const template = activeStep.question.template;
  const technicalKeywords = activeStep.question.technicalKeywords ?? [];
  const usableFacts = activeStep.question.sourceFactVersions.flatMap((ref) => {
    const fact = state.facts.find((item) => item.id === ref.factId);
    return fact === undefined ? [] : [fact];
  });
  const untranslatedFacts = activeStep.question.untranslatedFacts;

  const showTemplate =
    template !== undefined && activeStep.currentSupport === "frase-completa";
  const showTemplateKeywords =
    template !== undefined && activeStep.currentSupport === "palabras-clave";
  const isUnavailableHint =
    (activeStep.currentSupport === "frase-completa" &&
      !hasEnglishSentence &&
      template === undefined) ||
    (activeStep.currentSupport === "palabras-clave" && !hasEnglishKeywords);

  function handleChangeSupport(level: SupportLevelId) {
    void dispatch({
      type: "CHANGE_SUPPORT",
      level,
      turnId: activeStep.turnId,
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hasDraft) {
      setSubmitError("Escribe tu respuesta en inglés antes de enviarla.");
      return;
    }
    if (submittingTurnRef.current === activeStep.turnId) {
      return;
    }
    submittingTurnRef.current = activeStep.turnId;
    setSending(true);
    setSubmitError(null);

    let result;
    try {
      result = await dispatch({
        type: "SUBMIT_ATTEMPT",
        submissionId: activeStep.turnId,
        turnId: activeStep.turnId,
        draft: activeStep.draft,
      });
    } catch {
      submittingTurnRef.current = null;
      setSubmitError("No pudimos enviar tu respuesta. Sigue aquí: inténtalo otra vez.");
      return;
    } finally {
      setSending(false);
    }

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
    } else if (result.reason === "tutor_failed") {
      setSubmitError(
        "No pudimos revisar tu respuesta por un fallo del servicio. Tu borrador sigue aquí y tu próximo repaso no cambió; inténtalo de nuevo.",
      );
    } else if (result.reason === "storage_busy") {
      setSubmitError("Otra pestaña está guardando. Vuelve a enviar.");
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
                disabled={sending}
                onClick={() => handleChangeSupport(level.id)}
              >
                {level.label}
              </button>
            ))}
          </div>

          {showTemplate ? (
            <div className="prompt hint" aria-live="polite">
              <p className="hint-label">
                Plantilla para completar · no es una respuesta redactada
              </p>
              <div className="hint-columns">
                <TemplateLine template={template} />
                <div className="hint-facts">
                  <b>Hechos confirmados que puedes usar</b>
                  <ul>
                    {usableFacts.map((fact) => (
                      <li key={fact.id}>
                        {fact.text}{" "}
                        <span className="tag">
                          {fact.attribution === "equipo"
                            ? "Del equipo"
                            : "Tuyo"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : showTemplateKeywords ? (
            <div className="prompt hint" aria-live="polite">
              <p className="hint-label">Conectores y verbos de la plantilla</p>
              <p lang="en">{template.connectorKeywordsEn.join(" · ")}</p>
              <p className="hint-label">Nombres técnicos de tus hechos</p>
              {technicalKeywords.length > 0 ? (
                <p lang="en">{technicalKeywords.join(" · ")}</p>
              ) : (
                <p className="hint-empty">
                  Tus hechos no nombran tecnologías concretas.
                </p>
              )}
            </div>
          ) : (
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
                <p>
                  No hay pista en inglés para esta pregunta. Puedes responder
                  sin pistas con tus propias palabras.
                </p>
              )}
            </div>
          )}

          {template !== undefined ? (
            <p className="small">
              El tutor de ejemplo no redacta ni traduce tus hechos: la plantilla
              es fija y tú completas los huecos.
            </p>
          ) : (
            untranslatedFacts.length > 0 && (
              <div className="note" role="note">
                <strong>Hecho fuera de las pistas de ejemplo</strong>
                <p className="small">
                  El tutor de ejemplo aún no redacta frases en inglés para:{" "}
                  {untranslatedFacts.map((fact) => `«${fact}»`).join(", ")}.
                  Puedes incluirlo con tus propias palabras en tu respuesta.
                </p>
              </div>
            )
          )}

          <label className="field-label">
            <b>Tu respuesta en inglés</b>
            <textarea
              lang="en"
              rows={3}
              maxLength={MAX_DRAFT_LENGTH}
              placeholder="Escribe tu respuesta aquí…"
              value={activeStep.draft}
              readOnly={sending}
              onChange={(event) => {
                setSubmitError(null);
                void dispatch({
                  type: "UPDATE_DRAFT",
                  draft: event.target.value,
                  turnId: activeStep.turnId,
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
            <button
              type="submit"
              className="primary"
              disabled={!hasDraft || sending}
            >
              {sending ? "Enviando…" : "Revisar respuesta"} <ArrowIcon />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
