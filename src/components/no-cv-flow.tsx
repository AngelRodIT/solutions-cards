"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GUIDED_QUESTIONS } from "@/lib/cv/facts";
import { MAX_GUIDED_ANSWER_LENGTH } from "@/lib/cv/limits";
import { contentIdentity } from "@/lib/practice";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt } from "./icons";
import { RouteHeading } from "./route-heading";

export function NoCvFlow() {
  const router = useRouter();
  const { state, dispatch } = useGuestPractice();
  const [questionIndex, setQuestionIndex] = useState<0 | 1 | 2>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const currentQuestion = GUIDED_QUESTIONS[questionIndex];
  const currentValue = state.guidedAnswers[questionIndex];
  const answeredCount = state.guidedAnswers.filter(
    (answer) => answer.trim().length > 0,
  ).length;

  async function handleSubmitAnswers(confirmReplaceWork: boolean) {
    setErrorMessage(null);
    const result = await dispatch({
      type: "SUBMIT_GUIDED_ANSWERS",
      confirmReplaceWork,
    });

    if (result.valid) {
      setConfirmReplace(false);
      router.push("/hechos");
      return;
    }

    if (result.reason === "active_work_exists") {
      setConfirmReplace(true);
      return;
    }

    if (result.reason === "empty_guided_answers") {
      setErrorMessage(
        "Responde al menos una de las tres preguntas en español antes de pasar a confirmar hechos.",
      );
    }
  }

  function handleNextOrSubmit() {
    setErrorMessage(null);
    if (questionIndex === 0) {
      setQuestionIndex(1);
      return;
    }
    if (questionIndex === 1) {
      setQuestionIndex(2);
      return;
    }
    void handleSubmitAnswers(false);
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Sin CV</div>
        <RouteHeading>
          Cuéntalo <em>en español.</em>
        </RouteHeading>
        <p className="lead">
          Con dos o tres respuestas cortas ya tienes material real para
          practicar. En el siguiente paso confirmas qué hechos quieres usar.
        </p>

        <div className="side">
          <div className="note side-block">
            <strong>Respuestas literales</strong>
            <p className="small">
              No resumimos ni traducimos tus respuestas automáticamente. Cada
              respuesta crea un hecho pendiente para que tú lo confirmes.
            </p>
          </div>
        </div>

        <IllustrationArt kind="project" />
      </section>

      <section
        className="sheet"
        aria-label="Preguntas guiadas en español sin CV"
      >
        <div className="stack">
          <div className="between">
            <h2>Pregunta {currentQuestion.number} de 3</h2>
            <div className="step-nav" role="group" aria-label="Cambiar de pregunta">
              {([0, 1, 2] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  className="step-dot"
                  aria-current={questionIndex === idx ? "step" : undefined}
                  onClick={() => {
                    setErrorMessage(null);
                    setQuestionIndex(idx);
                  }}
                >
                  {idx + 1}
                  {state.guidedAnswers[idx].trim().length > 0 ? " ✓" : ""}
                </button>
              ))}
            </div>
          </div>

          {confirmReplace && (
            <div
              className="confirm-panel"
              role="region"
              aria-label="Confirmar reemplazo de preparación actual"
            >
              <div>
                <strong>¿Reemplazar tu preparación actual?</strong>
                <p className="small">
                  Ya tienes un CV, hechos o práctica guardada en este navegador.
                  Si continúas, se reemplazarán por estas respuestas sin CV.
                </p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="danger"
                  onClick={() => void handleSubmitAnswers(true)}
                >
                  Sí, usar estas respuestas
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConfirmReplace(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <label className="field-label">
            <span className="field-meta">
              <b>{currentQuestion.prompt}</b>
              <small>
                {currentValue.length} / {MAX_GUIDED_ANSWER_LENGTH}
              </small>
            </span>
            <textarea
              rows={4}
              maxLength={MAX_GUIDED_ANSWER_LENGTH}
              placeholder={currentQuestion.placeholder}
              value={currentValue}
              onChange={(event) => {
                setErrorMessage(null);
                void dispatch({
                  type: "UPDATE_GUIDED_ANSWER",
                  index: questionIndex,
                  text: event.target.value,
                  over: contentIdentity(state, "guided"),
                });
              }}
            />
          </label>

          <p className="small">{currentQuestion.helper}</p>

          {errorMessage !== null && (
            <p className="small" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="actions actions-flush">
            {questionIndex > 0 && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setErrorMessage(null);
                  setQuestionIndex((questionIndex - 1) as 0 | 1);
                }}
              >
                Anterior
              </button>
            )}

            <button
              type="button"
              className="primary"
              onClick={handleNextOrSubmit}
            >
              {questionIndex < 2
                ? "Siguiente pregunta"
                : "Revisar mis hechos"}{" "}
              <ArrowIcon />
            </button>

            {questionIndex < 2 && answeredCount > 0 && (
              <button
                type="button"
                className="secondary"
                onClick={() => handleSubmitAnswers(false)}
              >
                Ir a confirmar ({answeredCount})
              </button>
            )}

            <Link className="link" href="/objetivo">
              Subir un CV
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
