"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  canProceedFromFacts,
  describeReviewDayLabel,
  formatReviewDateEs,
  hasActiveDraft,
  type NextReviewItem,
  type TurnKind,
} from "@/lib/practice";
import { findSkillBySlug, type SkillSlug } from "@/lib/skills";
import { DeleteDataControl } from "./delete-data-control";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import { RouteHeading } from "./route-heading";
import { SupportMeter } from "./support-meter";

function shortTurnLabel(turnKind: TurnKind): string {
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

export function ProgressFlow() {
  const router = useRouter();
  const { hydrated, state, deletedNotice, dispatch } = useGuestPractice();
  const [pendingSkillSlug, setPendingSkillSlug] = useState<SkillSlug | null>(
    null,
  );

  const scheduledReviews: NextReviewItem[] = Object.values(
    state.nextReviews,
  ).filter((item): item is NextReviewItem => item !== undefined);

  const writtenAttempts = [...state.attempts].reverse();
  const hasProgress =
    hydrated && (writtenAttempts.length > 0 || scheduledReviews.length > 0);
  const now = new Date();
  const pendingSkill =
    pendingSkillSlug !== null ? findSkillBySlug(pendingSkillSlug) : undefined;

  function handlePracticeSkill(skill: SkillSlug) {
    if (!canProceedFromFacts(state)) {
      router.push("/hechos");
      return;
    }
    if (hasActiveDraft(state)) {
      setPendingSkillSlug(skill);
      return;
    }
    const result = dispatch({ type: "SELECT_SKILL", skill });
    if (result.valid) {
      router.push("/practica");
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

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Progreso · Sin cuenta</div>
        <RouteHeading>
          {!hasProgress ? (
            <>
              Aún no hay <em>repasos.</em>
            </>
          ) : scheduledReviews.length > 0 ? (
            <>
              Vuelve <em>mañana.</em>
            </>
          ) : (
            <>
              Tu avance <em>escrito.</em>
            </>
          )}
        </RouteHeading>
        <p className="lead">
          {!hasProgress
            ? "Termina una práctica escrita y te mostraremos la fecha de tu próximo repaso para el día siguiente."
            : "Tu avance vive solo en este navegador. Cada habilidad completada programa su próximo repaso para el día siguiente."}
        </p>

        <IllustrationArt kind="calendar" />
      </section>

      <section className="sheet" aria-label="Repasos y práctica escrita">
        <div className="stack">
          {hydrated && deletedNotice && (
            <div className="note" role="status">
              <strong>Datos locales borrados</strong>
              <p className="small">
                Se eliminó tu avance anterior de este navegador.
              </p>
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
                  Si empiezas «{pendingSkill.title}» ahora, se perderá tu
                  borrador actual.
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

          {!hasProgress ? (
            <>
              <h2>Empieza por aquí</h2>
              <p>
                {state.caseId === "daniela-rios"
                  ? `Confirma los hechos del caso ficticio de ${state.personName} y completa una práctica por escrito.`
                  : "Sube tu CV en PDF o responde sin CV, confirma tus hechos y completa una práctica por escrito."}
              </p>
              <div className="actions actions-flush">
                <Link
                  className="primary"
                  href={
                    canProceedFromFacts(state)
                      ? "/habilidad"
                      : state.facts.length > 0
                        ? "/hechos"
                        : "/objetivo"
                  }
                >
                  {canProceedFromFacts(state)
                    ? "Elegir qué practicar"
                    : state.facts.length > 0
                      ? "Revisar hechos"
                      : "Subir CV o puesto"}{" "}
                  <ArrowIcon />
                </Link>
              </div>
              <div className="rule">
                <h3>Práctica escrita</h3>
                <p className="small">Sin intentos todavía.</p>
              </div>
              <div className="rule">
                <h3>Práctica oral</h3>
                <p className="small">
                  La voz aún no está disponible. Puedes completar todo el
                  recorrido por escrito.
                </p>
              </div>
            </>
          ) : (
            <>
              <h2>Próximo repaso</h2>
              {scheduledReviews.length > 0 ? (
                <div className="stack">
                  {scheduledReviews.map((review) => {
                    const skill = findSkillBySlug(review.skill);
                    return (
                      <div className="note yellow" key={review.skill}>
                        <div className="between">
                          <h3>{skill?.title ?? review.skill}</h3>
                          <b>{describeReviewDayLabel(review.dueDate, now)}</b>
                        </div>
                        <p>
                          Fecha programada: {formatReviewDateEs(review.dueDate)}{" "}
                          · Modalidad escrita.
                        </p>
                        <div className="actions">
                          <button
                            type="button"
                            className="primary"
                            onClick={() => handlePracticeSkill(review.skill)}
                          >
                            Practicar ahora <ArrowIcon />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="small">
                  Termina los tres pasos de una habilidad para programar tu
                  próximo repaso para el día siguiente.
                </p>
              )}

              <div className="rule between">
                <h2>Práctica escrita</h2>
                <span className="good">
                  {writtenAttempts.length}{" "}
                  {writtenAttempts.length === 1 ? "intento" : "intentos"}
                </span>
              </div>

              <div>
                {writtenAttempts.slice(0, 6).map((attempt) => {
                  const skill = findSkillBySlug(attempt.skill);
                  return (
                    <div className="attempt" key={attempt.id}>
                      <span>
                        <b>{skill?.title ?? attempt.skill}</b> ·{" "}
                        {shortTurnLabel(attempt.turnKind)}
                      </span>
                      <SupportMeter level={attempt.maxSupportSeen} />
                      <span className="small">Escrito</span>
                    </div>
                  );
                })}
              </div>

              <div className="rule">
                <h3>Práctica oral</h3>
                <p className="small">
                  La voz aún no está disponible. Esta fase registra únicamente
                  intentos escritos.
                </p>
              </div>
            </>
          )}

          <div className="rule stack">
            <div>
              <h3>Datos en este navegador</h3>
              <p className="small">
                Sin cuenta, tus hechos editados, borradores, intentos y próximos
                repasos se guardan solo aquí. Puedes borrarlos cuando quieras.
              </p>
            </div>
            <DeleteDataControl variant="inline" />
          </div>
        </div>
      </section>
    </div>
  );
}
