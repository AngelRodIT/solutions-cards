"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AMBIGUOUS_FACT_SOURCE_TEXT,
  MAX_FACT_LENGTH,
  canProceedFromFacts,
  getConfirmedFacts,
  getRouteForStep,
  isActiveAttemptStep,
  type ResolvedAmbiguousDecision,
} from "@/lib/practice";
import { findSkillBySlug } from "@/lib/skills";
import { useGuestPractice } from "./guest-store";
import { ArrowIcon, IllustrationArt, TickIcon } from "./icons";
import { RouteHeading } from "./route-heading";

const AMBIGUOUS_OPTIONS: readonly {
  readonly value: ResolvedAmbiguousDecision;
  readonly label: string;
}[] = [
  { value: "yo", label: "Lo hice yo" },
  { value: "equipo", label: "Fue del equipo" },
  { value: "descartar", label: "Descartar" },
];

type PendingFactChange =
  | {
      readonly kind: "ambiguous";
      readonly decision: ResolvedAmbiguousDecision;
    }
  | {
      readonly kind: "edit";
      readonly factId: string;
      readonly text: string;
    };

export function FactsFlow() {
  const router = useRouter();
  const { hydrated, state, recoveryNotice, dispatch } = useGuestPractice();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [pendingChange, setPendingChange] = useState<PendingFactChange | null>(
    null,
  );

  const confirmedFacts = getConfirmedFacts(state.facts);
  const editableFacts = state.facts.filter(
    (fact) => !fact.ambiguous && fact.status === "confirmado",
  );
  const resolvedResultFact = state.facts.find(
    (fact) => fact.ambiguous && fact.status === "confirmado",
  );

  const totalCount =
    editableFacts.length + (state.ambiguousDecision === "descartar" ? 0 : 1);
  const canContinue = canProceedFromFacts(state);
  const hasPracticeInProgress =
    hydrated &&
    (isActiveAttemptStep(state.step) || state.step.kind === "revision");
  const preferredSkill =
    state.step.kind === "hechos" && state.step.preferredSkill !== undefined
      ? findSkillBySlug(state.step.preferredSkill)
      : undefined;

  function handleDecide(decision: ResolvedAmbiguousDecision) {
    const result = dispatch({ type: "DECIDE_AMBIGUOUS_FACT", decision });
    if (!result.valid && result.reason === "active_draft_exists") {
      setPendingChange({ kind: "ambiguous", decision });
      return;
    }
    setPendingChange(null);
  }

  function startEditing(factId: string, currentText: string) {
    setEditingId(factId);
    setEditDraft(currentText);
    setEditError(null);
    setPendingChange(null);
  }

  function handleSaveEdit(factId: string) {
    const trimmed = editDraft.trim();
    if (trimmed.length === 0) {
      setEditError("Escribe un hecho con texto antes de guardar.");
      return;
    }
    const result = dispatch({
      type: "EDIT_FACT",
      factId,
      text: trimmed,
    });
    if (!result.valid && result.reason === "active_draft_exists") {
      setPendingChange({ kind: "edit", factId, text: trimmed });
      return;
    }
    if (!result.valid && result.reason !== "unchanged_fact") {
      setEditError("No pudimos guardar el cambio en este hecho.");
      return;
    }
    setPendingChange(null);
    setEditingId(null);
    setEditDraft("");
    setEditError(null);
  }

  function handleConfirmPendingChange() {
    if (pendingChange === null) {
      return;
    }
    if (pendingChange.kind === "ambiguous") {
      dispatch({
        type: "DECIDE_AMBIGUOUS_FACT",
        decision: pendingChange.decision,
        discardActiveDraft: true,
      });
    } else {
      dispatch({
        type: "EDIT_FACT",
        factId: pendingChange.factId,
        text: pendingChange.text,
        discardActiveDraft: true,
      });
      setEditingId(null);
      setEditDraft("");
      setEditError(null);
    }
    setPendingChange(null);
  }

  function handleContinueFromFacts() {
    if (!canContinue) {
      return;
    }
    if (preferredSkill !== undefined) {
      const selected = dispatch({
        type: "SELECT_SKILL",
        skill: preferredSkill.slug,
      });
      if (selected.valid) {
        router.push("/practica");
        return;
      }
    }
    const proceeded = dispatch({ type: "PROCEED_TO_SKILLS" });
    if (proceeded.valid) {
      router.push("/habilidad");
    }
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">Caso ficticio · {state.personName}</div>
        <RouteHeading>
          ¿Qué hiciste <em>tú?</em>
        </RouteHeading>
        <p className="lead">
          Solo los hechos confirmados aparecerán en tus frases, pistas y
          revisión. Puedes editar un hecho o descartar lo que no te corresponde.
        </p>

        <div className="side">
          <details>
            <summary>Ver fragmento del CV</summary>
            <div className="note">
              <strong>{state.personName}</strong>
              {state.personRole && <p>{state.personRole}</p>}
              <p>{state.cvExcerpt}</p>
              <small>{state.cvFileName} · pág. 1</small>
            </div>
          </details>
        </div>

        <IllustrationArt kind="facts" />
      </section>

      <section className="sheet" aria-label="Hechos por confirmar">
        <div className="stack">
          {hydrated && recoveryNotice !== null && (
            <div className="note alert" role="status">
              <strong>
                {recoveryNotice === "incompatible_version"
                  ? "Datos guardados de otra versión"
                  : "Restauramos el caso de ejemplo"}
              </strong>
              <p className="small">
                {recoveryNotice === "incompatible_version"
                  ? "Los datos guardados pertenecen a otra versión del formato local. Los conservamos sin borrar; solo se reemplazarán si guardas un avance nuevo o borras tus datos."
                  : "Detectamos datos locales incompletos y cargamos una sesión limpia. Los datos anteriores solo se reemplazarán si guardas un avance nuevo o los borras."}
              </p>
            </div>
          )}

          {hydrated && state.phrasesInvalidatedNotice && (
            <div className="note" role="status">
              <strong>Frases actualizadas</strong>
              <p className="small">
                Cambiaste tus hechos confirmados. Las frases anteriores quedaron
                invalidadas y se regenerarán al volver a practicar.
              </p>
            </div>
          )}

          {pendingChange !== null && (
            <div
              className="confirm-panel"
              role="region"
              aria-label="Confirmar cambio de hecho con borrador activo"
            >
              <div>
                <strong>Tienes un borrador sin enviar</strong>
                <p className="small">
                  Este cambio invalida las frases de tu práctica en curso y
                  descartará el borrador escrito.
                </p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="danger"
                  onClick={handleConfirmPendingChange}
                >
                  Guardar cambio y descartar borrador
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setPendingChange(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <div className="between">
            <h2>Tu experiencia</h2>
            <span className="good">
              {confirmedFacts.length} de {totalCount} confirmados
            </span>
          </div>

          <div className="note yellow">
            <strong>
              {state.ambiguousDecision === "pendiente"
                ? "Falta aclarar el resultado"
                : "Decisión guardada"}
            </strong>
            <p>
              «{AMBIGUOUS_FACT_SOURCE_TEXT}» ¿A quién le corresponde el logro?
            </p>
            <div className="row" role="group" aria-label="Atribución del logro">
              {AMBIGUOUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="choice-btn"
                  aria-pressed={state.ambiguousDecision === option.value}
                  onClick={() => handleDecide(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            {editableFacts.map((fact) =>
              editingId === fact.id ? (
                <div className="item" key={fact.id}>
                  <div className="stack" style={{ gap: "10px" }}>
                    <label className="field-label">
                      <b>Editar hecho</b>
                      <textarea
                        rows={2}
                        maxLength={MAX_FACT_LENGTH}
                        value={editDraft}
                        onChange={(event) => {
                          setEditDraft(event.target.value);
                          setEditError(null);
                        }}
                      />
                    </label>
                    {editError !== null && (
                      <p className="small" role="alert">
                        {editError}
                      </p>
                    )}
                    <div className="row">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => handleSaveEdit(fact.id)}
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setEditingId(null);
                          setEditError(null);
                          setPendingChange(null);
                        }}
                      >
                        Cancelar
                      </button>
                      <small>Al cambiarlo, rehacemos sus frases.</small>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="item" key={fact.id}>
                  <TickIcon />
                  <div>
                    <span>{fact.text}</span>
                    <p className="small">{fact.sourceRef}</p>
                  </div>
                  <button
                    type="button"
                    className="edit"
                    onClick={() => startEditing(fact.id, fact.text)}
                    aria-label={`Editar: ${fact.text}`}
                  >
                    Editar
                  </button>
                </div>
              ),
            )}

            {resolvedResultFact !== undefined && (
              <div className="item">
                <TickIcon />
                <div>
                  <span>{resolvedResultFact.text}</span>
                  <p className="small">{resolvedResultFact.sourceRef}</p>
                </div>
              </div>
            )}
          </div>

          {canContinue ? (
            hasPracticeInProgress ? (
              <div className="actions actions-flush">
                <Link
                  className="primary"
                  href={getRouteForStep(state.step)}
                >
                  Continuar práctica <ArrowIcon />
                </Link>
                <Link className="link" href="/habilidad">
                  Elegir otra práctica
                </Link>
              </div>
            ) : state.step.kind === "hechos" ? (
              <div className="actions actions-flush">
                <button
                  type="button"
                  className="primary"
                  onClick={handleContinueFromFacts}
                >
                  {preferredSkill !== undefined
                    ? preferredSkill.actionLabel
                    : "Elegir qué practicar"}{" "}
                  <ArrowIcon />
                </button>
                {preferredSkill !== undefined && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      const res = dispatch({ type: "PROCEED_TO_SKILLS" });
                      if (res.valid) {
                        router.push("/habilidad");
                      }
                    }}
                  >
                    Ver las dos habilidades
                  </button>
                )}
              </div>
            ) : (
              <div className="actions actions-flush">
                <Link className="primary" href="/habilidad">
                  Elegir qué practicar <ArrowIcon />
                </Link>
              </div>
            )
          ) : (
            <p className="small">
              Elige una opción en el hecho pendiente para continuar.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
