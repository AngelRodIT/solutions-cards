"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  getSupportLabel,
  nextReducedSupport,
  resolveAccessibleRoute,
} from "@/lib/practice";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import { RouteHeading } from "./route-heading";
import { TemplateLine } from "./template-line";

export function ReviewFlow() {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();

  const accessibleRoute = resolveAccessibleRoute("/revision", state);

  useEffect(() => {
    if (hydrated && accessibleRoute !== "/revision") {
      router.replace(accessibleRoute);
    }
  }, [hydrated, accessibleRoute, router]);

  if (!hydrated) {
    return (
      <div className="layout">
        <section className="intro">
          <div className="kicker">Revisión escrita</div>
          <RouteHeading>Cargando revisión…</RouteHeading>
        </section>
        <section className="sheet">
          <p className="small">Recuperando tu intento guardado.</p>
        </section>
      </div>
    );
  }

  if (state.step.kind !== "revision" || accessibleRoute !== "/revision") {
    return null;
  }

  const revisionStep = state.step;
  const { attempt } = revisionStep;
  const { review } = attempt;
  const maxSupportLabel = getSupportLabel(attempt.maxSupportSeen);
  const reducedSupport = nextReducedSupport(attempt.maxSupportSeen);
  const reducedLabel = getSupportLabel(reducedSupport).toLowerCase();
  const hasReference = review.referenceSentenceEn.length > 0;

  async function handleNextStep() {
    if (revisionStep.fromTurn === "intento") {
      const result = await dispatch({ type: "START_RETRY" });
      if (result.valid) {
        router.push("/practica");
      }
      return;
    }

    if (revisionStep.fromTurn === "reintento") {
      const result = await dispatch({ type: "START_TRANSFER" });
      if (result.valid) {
        router.push("/practica");
      }
      return;
    }

    const result = await dispatch({ type: "COMPLETE_PRACTICE" });
    if (result.valid) {
      router.push("/resultado");
    }
  }

  const nextActionLabel =
    revisionStep.fromTurn === "intento"
      ? reducedSupport === "sin-pistas"
        ? "Reintentar sin pistas"
        : `Reintentar con ${reducedLabel}`
      : revisionStep.fromTurn === "reintento"
        ? "Probar una pregunta nueva"
        : "Ver resultado";

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Revisión escrita</div>
        <RouteHeading>
          {review.corrections.length === 0 ? (
            <>
              Compara <em>tu respuesta.</em>
            </>
          ) : review.corrections.length === 1 ? (
            <>
              Ajusta <em>un detalle.</em>
            </>
          ) : review.corrections.length === 2 ? (
            <>
              Ajusta <em>dos detalles.</em>
            </>
          ) : (
            <>
              Ajusta <em>{review.corrections.length} detalles.</em>
            </>
          )}
        </RouteHeading>
        <p className="lead">
          Mayor ayuda vista en este intento · {maxSupportLabel}.
        </p>

        <div className="side">
          <div className="note side-block" role="note">
            <strong>{review.disclaimer}</strong>
            <p className="small">
              Tutor simulado en el navegador. Si no reconoce un cambio concreto
              en tu texto, no inventa correcciones y muestra la referencia.
            </p>
          </div>
        </div>

        <IllustrationArt kind="practice" />
      </section>

      <section className="sheet" aria-label="Resultado de la revisión escrita">
        <div className="stack">
          <div>
            <h2>Tu respuesta</h2>
            <p lang="en" className="phrase" style={{ marginTop: "8px" }}>
              {review.originalText}
            </p>
          </div>

          {review.corrections.length > 0 ? (
            review.corrections.map((fix) => (
              <div className="rule" key={`${fix.before}-${fix.after}`}>
                <div className="phrase" lang="en">
                  <del>{fix.before}</del> → <ins>{fix.after}</ins>
                </div>
                <p style={{ marginTop: "7px" }}>{fix.reason}</p>
              </div>
            ))
          ) : hasReference ? (
            <div className="rule">
              <h3>Referencia para comparar</h3>
              <p lang="en" className="phrase" style={{ marginTop: "8px" }}>
                {review.referenceSentenceEn}
              </p>
              <p className="small" style={{ marginTop: "8px" }}>
                Este tutor de ejemplo no detectó correcciones puntuales en tu
                texto. Compáralo con la referencia basada en tus hechos
                confirmados.
              </p>
            </div>
          ) : review.template !== undefined ? null : (
            <div className="rule">
              <h3>Sin frase de referencia en inglés</h3>
              <p className="small" style={{ marginTop: "8px" }}>
                El tutor de ejemplo no redacta frases en inglés para hechos
                propios o editados. Conservamos tu respuesta intacta para que
                puedas seguir practicando o ajustar tus hechos.
              </p>
              <div className="row" style={{ marginTop: "8px" }}>
                <Link className="link" href="/hechos">
                  Volver a Hechos
                </Link>
              </div>
            </div>
          )}

          {review.template !== undefined && (
            <div className="rule">
              <h3>Plantilla para comparar</h3>
              <TemplateLine template={review.template} />
              <p className="small" style={{ marginTop: "8px" }}>
                Es un armazón fijo, no una respuesta redactada. Comprueba si
                completaste cada hueco con tus hechos.
              </p>
            </div>
          )}

          {review.untranslatedFacts.length > 0 && hasReference && (
            <p className="small">
              Nota: el tutor de ejemplo no redacta frases para hechos propios o
              editados; quedó fuera de la referencia:{" "}
              {review.untranslatedFacts.map((fact) => `«${fact}»`).join(", ")}.
            </p>
          )}

          {review.communicatedIdeas.length > 0 && (
            <div className="rule">
              <h3>Ideas comunicadas</h3>
              <ul className="evidence-list">
                {review.communicatedIdeas.map((item) => (
                  <li key={item.idea}>
                    <span>{item.idea}</span>{" "}
                    <span className="small">
                      — «<span lang="en">{item.evidenceFragment}</span>»
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.untranslatedFacts.length > 0 && (
            <p className="small">
              El tutor de ejemplo no comprueba ideas en hechos propios o
              editados, así que no las da por comunicadas.
            </p>
          )}

          <div className="note yellow">
            <strong>En el siguiente intento</strong>
            <p>{review.nextTurnTip}</p>
          </div>

          <div className="actions actions-flush">
            <button
              type="button"
              className="primary"
              onClick={handleNextStep}
            >
              {nextActionLabel} <ArrowIcon />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
