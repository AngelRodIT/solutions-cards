"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_CV_TEXT_LENGTH, MAX_PROPOSED_FACTS } from "@/lib/cv/limits";
import {
  AMBIGUOUS_FACT_SOURCE_TEXT,
  MAX_FACT_LENGTH,
  canProceedFromFacts,
  contentIdentity,
  getConfirmedFacts,
  getFactsScreenPolicy,
  getRouteForStep,
  getUnfinishedCycleInfo,
  isActiveAttemptStep,
  isFactBlockedByStaleCv,
  type PracticeFact,
  type ResolvedAmbiguousDecision,
  type TransitionResult,
} from "@/lib/practice";
import { findSkillBySlug } from "@/lib/skills";
import { ConfirmPanel } from "./cycle-guard";
import { getLatestGuestState, useGuestPractice } from "./guest-store";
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

/** El hecho tal como estaba al abrir su editor. */
interface OpenedFact {
  readonly version: number;
  readonly text: string;
  readonly ambiguous: boolean;
}

type PendingFactChange =
  | {
      readonly kind: "ambiguous";
      readonly factId: string;
      readonly decision: ResolvedAmbiguousDecision;
    }
  | {
      readonly kind: "edit";
      readonly factId: string;
      readonly text: string;
      readonly opened: OpenedFact;
    }
  | {
      readonly kind: "discard";
      readonly factId: string;
    }
  | {
      readonly kind: "repropose-cv";
    }
  | {
      readonly kind: "switch-sample";
    };

function attributionLabel(fact: PracticeFact): string | null {
  if (!fact.ambiguous) {
    return null;
  }
  if (fact.attribution === "yo") {
    return "Lo hice yo";
  }
  if (fact.attribution === "equipo") {
    return "Fue del equipo";
  }
  return null;
}

export function FactsFlow() {
  const router = useRouter();
  const { hydrated, state, recoveryNotice, dispatch } = useGuestPractice();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [openedFact, setOpenedFact] = useState<OpenedFact | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [newFactText, setNewFactText] = useState("");
  const [newFactError, setNewFactError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [pendingChange, setPendingChange] = useState<PendingFactChange | null>(
    null,
  );
  const [cvReproposedNotice, setCvReproposedNotice] = useState(false);

  const isSampleCase = state.caseId === "daniela-rios";
  const confirmedFacts = getConfirmedFacts(state.facts);
  const pendingAmbiguousFacts = state.facts.filter(
    (fact) => fact.ambiguous && fact.status === "pendiente",
  );
  const pendingRegularFacts = state.facts.filter(
    (fact) => !fact.ambiguous && fact.status === "pendiente",
  );
  const discardedFacts = state.facts.filter(
    (fact) => fact.status === "descartado",
  );
  const activeFactsCount = state.facts.length - discardedFacts.length;

  const canContinue = canProceedFromFacts(state);
  const policy = getFactsScreenPolicy(state);
  const omittedItems = [
    ...state.omittedContacts.map((item) => ({
      ...item,
      reason: item.reason ?? ("contact" as const),
    })),
    ...state.omittedShortFragments.map((item) => ({
      ...item,
      reason: item.reason ?? ("too_short" as const),
    })),
  ];
  const omittedContactCount = state.omittedContacts.length;
  const omittedShortCount = state.omittedShortFragments.length;
  const omittedSummaryLabel =
    omittedContactCount > 0 && omittedShortCount > 0
      ? `Se omitieron ${omittedItems.length} fragmentos (${omittedContactCount} de contacto y ${omittedShortCount} ${omittedShortCount === 1 ? "corto" : "cortos"})`
      : omittedShortCount > 0
        ? omittedShortCount === 1
          ? "Se omitió 1 fragmento corto"
          : `Se omitieron ${omittedShortCount} fragmentos cortos`
        : omittedContactCount === 1
          ? "Se omitió 1 fragmento por parecer dato de contacto"
          : `Se omitieron ${omittedContactCount} fragmentos por parecer datos de contacto`;
  const cycle = getUnfinishedCycleInfo(state);
  const hasPracticeInProgress =
    hydrated &&
    (isActiveAttemptStep(state.step) || state.step.kind === "revision");
  const preferredSkill =
    state.step.kind === "hechos" && state.step.preferredSkill !== undefined
      ? findSkillBySlug(state.step.preferredSkill)
      : undefined;

  function needsAbandonConfirm(result: TransitionResult): boolean {
    return (
      !result.valid &&
      (result.reason === "active_draft_exists" ||
        result.reason === "unfinished_cycle_exists")
    );
  }

  async function handleDecideAttribution(
    factId: string,
    decision: ResolvedAmbiguousDecision,
  ) {
    const result = await dispatch({
      type: "DECIDE_FACT_ATTRIBUTION",
      factId,
      decision,
    });
    if (needsAbandonConfirm(result)) {
      setPendingChange({ kind: "ambiguous", factId, decision });
      return;
    }
    setPendingChange(null);
  }

  function handleConfirmFact(factId: string) {
    void dispatch({ type: "CONFIRM_FACT", factId });
  }

  async function handleDiscardFact(factId: string) {
    const result = await dispatch({ type: "DISCARD_FACT", factId });
    if (needsAbandonConfirm(result)) {
      setPendingChange({ kind: "discard", factId });
      return;
    }
    setPendingChange(null);
  }

  function handleRestoreFact(factId: string) {
    void dispatch({ type: "RESTORE_FACT", factId });
  }

  function startEditing(fact: PracticeFact) {
    setEditingId(fact.id);
    setEditDraft(fact.text);
    setOpenedFact(fact);
    setEditError(null);
    setPendingChange(null);
  }

  function closeEditor() {
    setEditingId(null);
    setEditDraft("");
    setEditError(null);
    setPendingChange(null);
  }

  async function saveEdit(
    factId: string,
    text: string,
    opened: OpenedFact,
    abandonConfirmed: boolean,
  ) {
    const result = await dispatch({
      type: "EDIT_FACT",
      factId,
      text,
      expectedVersion: opened.version,
      expectedText: opened.text,
      discardActiveDraft: abandonConfirmed,
      abandonUnfinishedCycle: abandonConfirmed,
    });
    if (needsAbandonConfirm(result)) {
      setPendingChange({ kind: "edit", factId, text, opened });
      return;
    }
    if (!result.valid && result.reason === "fact_changed_elsewhere") {
      const current = getLatestGuestState().facts.find(
        (fact) => fact.id === factId,
      );
      setPendingChange(null);
      if (current === undefined) {
        setEditError(
          "Este hecho ya no existe: tu preparación cambió en otra pestaña. Tu texto sigue aquí para que puedas copiarlo.",
        );
        return;
      }
      // Guardar otra vez reemplaza a sabiendas el texto que se muestra.
      setOpenedFact(current);
      setEditError(
        `Este hecho cambió en otra pestaña y no guardamos tu cambio. Ahora dice: «${current.text}»${current.status === "descartado" ? " (descartado)" : ""}. Tu texto sigue aquí; guarda otra vez para reemplazarlo.`,
      );
      return;
    }
    if (!result.valid && result.reason !== "unchanged_fact") {
      setEditError("No pudimos guardar el cambio en este hecho.");
      return;
    }
    closeEditor();
  }

  async function handleSaveEdit(factId: string) {
    const trimmed = editDraft.trim();
    if (trimmed.length === 0) {
      setEditError("Escribe un hecho con texto antes de guardar.");
      return;
    }
    if (openedFact !== null) {
      await saveEdit(factId, trimmed, openedFact, false);
    }
  }

  async function handleAddFactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newFactText.trim();
    if (trimmed.length === 0) {
      setNewFactError("Escribe un hecho sobre tu experiencia antes de añadirlo.");
      return;
    }
    const result = await dispatch({
      type: "ADD_CUSTOM_FACT",
      text: trimmed,
      confirmImmediately: true,
    });
    if (result.valid) {
      setNewFactText("");
      setNewFactError(null);
      setShowAddForm(false);
    } else {
      setNewFactError("No pudimos añadir este hecho.");
    }
  }

  async function handleReproposeFromCv() {
    setCvReproposedNotice(false);
    const result = await dispatch({ type: "PROPOSE_FACTS_FROM_CV" });
    if (!result.valid && result.reason === "active_work_exists") {
      setPendingChange({ kind: "repropose-cv" });
      return;
    }
    if (result.valid) {
      setCvReproposedNotice(true);
    }
  }

  async function handleSwitchToSample() {
    const result = await dispatch({ type: "SWITCH_TO_SAMPLE_CASE" });
    if (!result.valid && result.reason === "active_work_exists") {
      setPendingChange({ kind: "switch-sample" });
      return;
    }
    if (result.valid) {
      setPendingChange(null);
    }
  }

  async function handleConfirmPendingChange() {
    if (pendingChange === null) {
      return;
    }
    const current = pendingChange;
    const confirmed = {
      discardActiveDraft: true,
      abandonUnfinishedCycle: true,
    };
    setPendingChange(null);

    if (current.kind === "ambiguous") {
      await dispatch({
        type: "DECIDE_FACT_ATTRIBUTION",
        factId: current.factId,
        decision: current.decision,
        ...confirmed,
      });
      return;
    }

    if (current.kind === "discard") {
      await dispatch({
        type: "DISCARD_FACT",
        factId: current.factId,
        ...confirmed,
      });
      return;
    }

    if (current.kind === "repropose-cv") {
      const res = await dispatch({
        type: "PROPOSE_FACTS_FROM_CV",
        confirmReplaceWork: true,
      });
      if (res.valid) {
        setCvReproposedNotice(true);
      }
      return;
    }

    if (current.kind === "switch-sample") {
      await dispatch({
        type: "SWITCH_TO_SAMPLE_CASE",
        confirmReplaceWork: true,
      });
      return;
    }

    await saveEdit(current.factId, current.text, current.opened, true);
  }

  async function handleContinueFromFacts() {
    if (!canContinue) {
      return;
    }
    if (preferredSkill !== undefined) {
      const selected = await dispatch({
        type: "SELECT_SKILL",
        skill: preferredSkill.slug,
      });
      if (selected.valid) {
        router.push("/practica");
        return;
      }
    }
    const proceeded = await dispatch({ type: "PROCEED_TO_SKILLS" });
    if (proceeded.valid) {
      router.push("/habilidad");
    }
  }

  const kickerText = isSampleCase
    ? `Caso ficticio · ${state.personName}`
    : state.sourceKind === "uploaded-pdf"
      ? state.targetRole
        ? `Tu CV · ${state.targetRole}`
        : "Tu CV"
      : state.sourceKind === "sin-cv"
        ? state.targetRole
          ? `Sin CV · ${state.targetRole}`
          : "Sin CV"
        : state.targetRole || "Tus hechos";

  const editableSampleFacts = state.facts.filter(
    (fact) => !fact.ambiguous && fact.status === "confirmado",
  );
  const resolvedSampleFact = state.facts.find(
    (fact) => fact.ambiguous && fact.status === "confirmado",
  );

  // Si otra pestaña descartó o reemplazó el hecho, lo escrito sigue a la vista.
  const editorLostItsPlace =
    editingId !== null &&
    !state.facts.some(
      (fact) => fact.id === editingId && fact.status !== "descartado",
    );

  function renderFactEditor(fact: {
    readonly id: string;
    readonly ambiguous: boolean;
  }) {
    return (
      <div className="fact-block" key={fact.id}>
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
              onClick={() => void handleSaveEdit(fact.id)}
            >
              Guardar
            </button>
            <button
              type="button"
              className="link"
              onClick={closeEditor}
            >
              Cancelar
            </button>
            <small>
              Al cambiarlo, rehacemos sus frases
              {fact.ambiguous && " y volvemos a preguntar quién lo hizo"}.
            </small>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">{kickerText}</div>
        <RouteHeading>
          ¿Qué hiciste <em>tú?</em>
        </RouteHeading>
        <p className="lead">
          Solo los hechos que confirmes aparecerán en tu práctica. Ningún
          fragmento leído de tu CV se confirma automáticamente.
        </p>

        <div className="side">
          {isSampleCase ? (
            <details>
              <summary>Ver fragmento del CV</summary>
              <div className="note">
                <strong>{state.personName}</strong>
                {state.personRole && <p>{state.personRole}</p>}
                <p>{state.cvExcerpt}</p>
                <small>{state.cvFileName} · pág. 1</small>
              </div>
            </details>
          ) : state.cvPages.length > 0 ? (
            <>
              <details>
                <summary>Ver texto extraído del CV</summary>
                <div className="stack" style={{ marginTop: "8px" }}>
                  {state.cvPages.map((page) => (
                    <div className="note" key={page.pageNumber}>
                      <strong>
                        {state.cvFileName} · pág. {page.pageNumber}
                      </strong>
                      <p className="pre small">{page.text}</p>
                    </div>
                  ))}
                </div>
              </details>

              <details>
                <summary>Corregir el texto leído</summary>
                <div className="stack" style={{ marginTop: "8px" }}>
                  {state.cvPages.map((page) => (
                    <label className="field-label" key={page.pageNumber}>
                      <b className="small">
                        {state.cvFileName} · pág. {page.pageNumber}
                      </b>
                      <textarea
                        rows={5}
                        maxLength={MAX_CV_TEXT_LENGTH}
                        value={page.text}
                        onChange={(event) => {
                          setCvReproposedNotice(false);
                          dispatch({
                            type: "UPDATE_CV_PAGE_TEXT",
                            pageNumber: page.pageNumber,
                            text: event.target.value,
                            over: contentIdentity(state, "cv"),
                          });
                        }}
                      />
                    </label>
                  ))}
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void handleReproposeFromCv()}
                    >
                      Volver a proponer hechos
                    </button>
                  </div>
                </div>
              </details>
            </>
          ) : state.sourceKind === "sin-cv" && state.cvExcerpt.length > 0 ? (
            <details>
              <summary>Ver respuestas sin CV</summary>
              <div className="note">
                <p className="pre small">{state.cvExcerpt}</p>
              </div>
            </details>
          ) : null}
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
                  : "Iniciamos una sesión limpia"}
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

          {hydrated && !isSampleCase && policy.proposalStale && (
            <div className="note yellow" role="status">
              <strong>Editaste el texto leído del CV</strong>
              <p className="small">
                Los hechos que salieron del CV son de la versión anterior del
                texto. Confirmarlos, atribuirlos o añadir excedentes queda
                bloqueado hasta actualizar las propuestas. Los que añadiste a
                mano se pueden seguir usando y se conservan.
              </p>
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  onClick={() => void handleReproposeFromCv()}
                >
                  Actualizar hechos desde el texto editado
                </button>
              </div>
            </div>
          )}

          {cvReproposedNotice && (
            <div className="note" role="status">
              <strong>Hechos actualizados desde el texto editado</strong>
              <p className="small">
                Todos los fragmentos propuestos comienzan pendientes hasta que
                los confirmes.
              </p>
            </div>
          )}

          {pendingChange !== null && (
            <ConfirmPanel
              title={
                pendingChange.kind === "switch-sample"
                  ? "¿Cambiar al CV de ejemplo de Daniela Ríos?"
                  : pendingChange.kind === "repropose-cv"
                    ? "¿Regenerar hechos desde el texto editado?"
                    : cycle?.hasDraft
                      ? "Tienes un borrador sin enviar"
                      : "Tienes un ciclo a medias"
              }
              confirmLabel={
                pendingChange.kind === "switch-sample"
                  ? "Sí, usar el ejemplo"
                  : pendingChange.kind === "repropose-cv"
                    ? "Sí, actualizar hechos"
                    : cycle?.hasDraft
                      ? "Guardar cambio y descartar borrador"
                      : "Guardar cambio y abandonar el ciclo"
              }
              onConfirm={() => void handleConfirmPendingChange()}
              onCancel={() => setPendingChange(null)}
            >
              {pendingChange.kind === "switch-sample"
                ? "Se reemplazará tu preparación actual por el caso ficticio de Daniela Ríos."
                : pendingChange.kind === "repropose-cv"
                  ? "Se reemplazarán los hechos que salieron del CV por propuestas pendientes y se descartará la práctica en curso. Los que añadiste a mano se conservan."
                  : "Este cambio invalida tu práctica en curso."}
              {cycle !== null && ` ${cycle.pendingSummaryEs}`}
            </ConfirmPanel>
          )}

          {editorLostItsPlace &&
            renderFactEditor({
              id: editingId,
              ambiguous: openedFact?.ambiguous ?? false,
            })}

          {!isSampleCase && state.facts.length === 0 ? (
            <>
              <h2>Aún no tienes hechos</h2>
              <p>
                Sube tu CV en PDF con texto seleccionable, responde tres
                preguntas en español o añade tus hechos aquí mismo.
              </p>
              <div className="actions actions-flush">
                <Link className="primary" href="/objetivo">
                  Subir mi CV y puesto <ArrowIcon />
                </Link>
                <Link className="secondary" href="/sin-cv">
                  Seguir sin CV
                </Link>
                <button
                  type="button"
                  className="link"
                  onClick={() => void handleSwitchToSample()}
                >
                  Usar un CV de ejemplo
                </button>
              </div>
            </>
          ) : isSampleCase ? (
            <>
              <div className="between">
                <h2>Tu experiencia</h2>
                <span className="good">
                  {confirmedFacts.length} de {activeFactsCount} confirmados
                </span>
              </div>

              <div className="note yellow">
                <strong>
                  {state.ambiguousDecision === "pendiente"
                    ? "Falta aclarar el resultado"
                    : "Decisión guardada"}
                </strong>
                <p>
                  «{AMBIGUOUS_FACT_SOURCE_TEXT}» ¿A quién le corresponde el
                  logro?
                </p>
                <div
                  className="row"
                  role="group"
                  aria-label="Atribución del logro"
                >
                  {AMBIGUOUS_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="choice-btn"
                      aria-pressed={state.ambiguousDecision === option.value}
                      onClick={() =>
                        void handleDecideAttribution("response-time", option.value)
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                {editableSampleFacts.map((fact) =>
                  editingId === fact.id ? (
                    renderFactEditor(fact)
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
                        onClick={() => startEditing(fact)}
                        aria-label={`Editar: ${fact.text}`}
                      >
                        Editar
                      </button>
                    </div>
                  ),
                )}

                {resolvedSampleFact !== undefined && (
                  <div className="item">
                    <TickIcon />
                    <div>
                      <span>{resolvedSampleFact.text}</span>
                      <p className="small">{resolvedSampleFact.sourceRef}</p>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="between">
                <h2>Tu experiencia</h2>
                <span className="good">
                  {confirmedFacts.length} de {activeFactsCount} confirmados
                </span>
              </div>

              {pendingAmbiguousFacts.length > 0 && (
                <div className="stack" style={{ gap: "12px" }}>
                  <h3>Aclara quién lo hizo ({pendingAmbiguousFacts.length})</h3>
                  {pendingAmbiguousFacts.map((fact) =>
                    editingId === fact.id ? (
                      renderFactEditor(fact)
                    ) : (
                      <div className="note yellow" key={fact.id}>
                        <strong>¿Lo hiciste tú o tu equipo?</strong>
                        <p>«{fact.text}»</p>
                        <p className="small">{fact.sourceRef}</p>
                        <div
                          className="row"
                          role="group"
                          aria-label={`Atribución para: ${fact.text}`}
                        >
                          {AMBIGUOUS_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              className="choice-btn"
                              disabled={isFactBlockedByStaleCv(state, fact)}
                              aria-pressed={fact.attribution === option.value}
                              onClick={() =>
                                void handleDecideAttribution(fact.id, option.value)
                              }
                            >
                              {option.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="edit"
                            onClick={() => startEditing(fact)}
                          >
                            Editar
                          </button>
                        </div>
                      </div>
                    ),
                  )}
                </div>
              )}

              {pendingRegularFacts.length > 0 && (
                <div className="stack" style={{ gap: "4px" }}>
                  <h3>
                    Pendientes de confirmar ({pendingRegularFacts.length})
                  </h3>
                  <p className="small">
                    Confirma solo lo que realmente hiciste y quieras practicar.
                  </p>
                  <div>
                    {pendingRegularFacts.map((fact) =>
                      editingId === fact.id ? (
                        renderFactEditor(fact)
                      ) : (
                        <div className="fact-block" key={fact.id}>
                          <div>
                            <p>{fact.text}</p>
                            <p className="small">{fact.sourceRef}</p>
                            {fact.text !== fact.sourceExcerpt && (
                              <p className="fact-excerpt">
                                Fragmento original: «{fact.sourceExcerpt}»
                              </p>
                            )}
                          </div>
                          <div className="fact-actions">
                            <button
                              type="button"
                              className="choice-btn"
                              disabled={isFactBlockedByStaleCv(state, fact)}
                              onClick={() => handleConfirmFact(fact.id)}
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              className="edit"
                              onClick={() => startEditing(fact)}
                              aria-label={`Editar: ${fact.text}`}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="edit"
                              onClick={() => void handleDiscardFact(fact.id)}
                              aria-label={`Descartar: ${fact.text}`}
                            >
                              Descartar
                            </button>
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              )}

              {confirmedFacts.length > 0 && (
                <div className="stack" style={{ gap: "4px" }}>
                  <h3>Confirmados ({confirmedFacts.length})</h3>
                  <div>
                    {confirmedFacts.map((fact) =>
                      editingId === fact.id ? (
                        renderFactEditor(fact)
                      ) : (
                        <div className="fact-block" key={fact.id}>
                          <div className="fact-header">
                            <TickIcon />
                            <div>
                              <p>{fact.text}</p>
                              <div className="row" style={{ marginTop: "4px", gap: "8px" }}>
                                <span className="small">{fact.sourceRef}</span>
                                {attributionLabel(fact) !== null && (
                                  <span className="tag ok">
                                    {attributionLabel(fact)}
                                  </span>
                                )}
                              </div>
                              {fact.text !== fact.sourceExcerpt && (
                                <p className="fact-excerpt">
                                  Fragmento original: «{fact.sourceExcerpt}»
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="fact-actions">
                            {fact.ambiguous && (
                              <>
                                <button
                                  type="button"
                                  className="choice-btn"
                                  disabled={isFactBlockedByStaleCv(state, fact)}
                                  aria-pressed={fact.attribution === "yo"}
                                  onClick={() =>
                                    void handleDecideAttribution(fact.id, "yo")
                                  }
                                >
                                  Lo hice yo
                                </button>
                                <button
                                  type="button"
                                  className="choice-btn"
                                  disabled={isFactBlockedByStaleCv(state, fact)}
                                  aria-pressed={fact.attribution === "equipo"}
                                  onClick={() =>
                                    void handleDecideAttribution(fact.id, "equipo")
                                  }
                                >
                                  Fue del equipo
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="edit"
                              onClick={() => startEditing(fact)}
                              aria-label={`Editar: ${fact.text}`}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="edit"
                              onClick={() => void handleDiscardFact(fact.id)}
                              aria-label={`Descartar: ${fact.text}`}
                            >
                              Descartar
                            </button>
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              )}

              {discardedFacts.length > 0 && (
                <details>
                  <summary>
                    Hechos descartados ({discardedFacts.length})
                  </summary>
                  <div>
                    {discardedFacts.map((fact) => (
                      <div className="item" key={fact.id}>
                        <div>
                          <span className="small">{fact.text}</span>
                          <p className="small">{fact.sourceRef}</p>
                        </div>
                        <button
                          type="button"
                          className="edit"
                          onClick={() => handleRestoreFact(fact.id)}
                        >
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {state.overflowFacts.length > 0 && (
                <details>
                  <summary>
                    {state.overflowFacts.length === 1
                      ? `Hay 1 hecho más en tu CV además de los primeros ${MAX_PROPOSED_FACTS}`
                      : `Hay ${state.overflowFacts.length} hechos más en tu CV además de los primeros ${MAX_PROPOSED_FACTS}`}
                  </summary>
                  <div
                    className="stack"
                    style={{ gap: "10px", marginTop: "8px" }}
                  >
                    <p className="small">
                      Mostramos primero hasta {MAX_PROPOSED_FACTS} propuestas
                      para facilitar la revisión. Puedes añadir cualquier
                      fragmento restante como pendiente para confirmarlo.
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="secondary"
                        disabled={!policy.canPromoteOverflow}
                        onClick={() =>
                          void dispatch({ type: "PROMOTE_ALL_OVERFLOW_FACTS" })
                        }
                      >
                        Añadir todos ({state.overflowFacts.length})
                      </button>
                    </div>
                    <div>
                      {state.overflowFacts.map((fact) => (
                        <div className="item" key={fact.id}>
                          <div>
                            <span className="small">{fact.text}</span>
                            <p className="small">{fact.sourceRef}</p>
                          </div>
                          <button
                            type="button"
                            className="edit"
                            disabled={!policy.canPromoteOverflow}
                            onClick={() =>
                              void dispatch({
                                type: "PROMOTE_OVERFLOW_FACT",
                                factId: fact.id,
                              })
                            }
                          >
                            Añadir a la lista
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              )}
            </>
          )}

          {!isSampleCase && omittedItems.length > 0 && (
            <details>
              <summary>{omittedSummaryLabel}</summary>
              <div className="stack" style={{ gap: "8px", marginTop: "8px" }}>
                <p className="small">
                  Omitimos datos de contacto y fragmentos cortos para mantener
                  la lista clara. Si alguno corresponde a tu experiencia, puedes
                  añadirlo para revisarlo.
                </p>
                <div>
                  {omittedItems.map((item, idx) => {
                    const alreadyAdded = state.facts.some(
                      (fact) =>
                        fact.text === item.text && fact.status !== "descartado",
                    );
                    const reasonLabel =
                      item.reason === "too_short"
                        ? "Fragmento corto"
                        : "Dato de contacto";
                    return (
                      <div
                        className="item"
                        key={`${item.reason}-${item.sourceRef}-${idx}`}
                      >
                        <div>
                          <span className="small">{item.text}</span>
                          <div
                            className="row"
                            style={{ marginTop: "4px", gap: "8px" }}
                          >
                            <span className="small">{item.sourceRef}</span>
                            <span className="tag">{reasonLabel}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="edit"
                          disabled={alreadyAdded || !policy.canPromoteOverflow}
                          onClick={() =>
                            void dispatch({
                              type: "ADD_CUSTOM_FACT",
                              text: item.text,
                              confirmImmediately: false,
                              sourceRef: item.sourceRef,
                              sourcePage: item.sourcePage,
                            })
                          }
                        >
                          {alreadyAdded ? "Ya en tu lista" : "Añadir como hecho"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
          )}

          {!isSampleCase && (
            <div className="rule">
              {showAddForm ? (
                <form
                  className="stack"
                  style={{ gap: "10px" }}
                  onSubmit={handleAddFactSubmit}
                >
                  <label className="field-label">
                    <b>Añadir un hecho sobre tu experiencia</b>
                    <textarea
                      rows={2}
                      maxLength={MAX_FACT_LENGTH}
                      placeholder="Ejemplo: diseñé pruebas automáticas en Playwright para pagos."
                      value={newFactText}
                      onChange={(event) => {
                        setNewFactText(event.target.value);
                        setNewFactError(null);
                      }}
                    />
                  </label>
                  {newFactError !== null && (
                    <p className="small" role="alert">
                      {newFactError}
                    </p>
                  )}
                  <div className="row">
                    <button type="submit" className="secondary">
                      Añadir hecho
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setShowAddForm(false);
                        setNewFactError(null);
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setShowAddForm(true)}
                >
                  Añadir un hecho
                </button>
              )}
            </div>
          )}

          {canContinue ? (
            <>
              {!isSampleCase &&
                pendingAmbiguousFacts.length + pendingRegularFacts.length >
                  0 && (
                  <p className="small">
                    Usaremos únicamente los {confirmedFacts.length}{" "}
                    {confirmedFacts.length === 1
                      ? "hecho confirmado"
                      : "hechos confirmados"}
                    . Los{" "}
                    {pendingAmbiguousFacts.length + pendingRegularFacts.length}{" "}
                    pendientes quedarán fuera hasta que los confirmes.
                  </p>
                )}

              {hasPracticeInProgress ? (
                <div className="actions actions-flush">
                  <Link
                    className={
                      policy.primaryAction === "continue"
                        ? "primary"
                        : "secondary"
                    }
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
                    className={
                      policy.primaryAction === "continue"
                        ? "primary"
                        : "secondary"
                    }
                    onClick={() => void handleContinueFromFacts()}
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
                      onClick={async () => {
                        const res = await dispatch({
                          type: "PROCEED_TO_SKILLS",
                        });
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
                  <Link
                    className={
                      policy.primaryAction === "continue"
                        ? "primary"
                        : "secondary"
                    }
                    href="/habilidad"
                  >
                    Elegir qué practicar <ArrowIcon />
                  </Link>
                </div>
              )}
            </>
          ) : state.facts.length > 0 ? (
            <p className="small">
              {isSampleCase
                ? "Elige una opción en el hecho pendiente para continuar."
                : "Confirma al menos un hecho (o aclara quién lo hizo) para continuar a la práctica."}
            </p>
          ) : null}

          <div className="rule row">
            <Link className="link" href="/objetivo">
              {isSampleCase ? "Subir mi propio CV" : "Cambiar CV o puesto"}
            </Link>
            {!isSampleCase && (
              <button
                type="button"
                className="link"
                onClick={() => void handleSwitchToSample()}
              >
                Usar un CV de ejemplo
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
