"use client";

import { useMemo, useState } from "react";
import {
  EXAMPLE_SUMMARY,
  MAX_SAVED_AGENT_FAULTS,
  buildAgentContext,
  buildAgentMessage,
  getChosenFaults,
  parseSummary,
  type SummaryOrigin,
} from "@/lib/agent-handoff";
import {
  listEvaluatedAgentFaults,
  type TransitionResult,
} from "@/lib/practice";
import type { SupportLevelId } from "@/lib/skills";
import { useGuestPractice } from "../guest-store";
import { RouteHeading } from "../route-heading";
import { PasteView, type ParseFailure } from "./paste-view";
import { PracticeAgentView } from "./practice-view";
import { PrepareView, type AgentName } from "./prepare-view";
import { ReviewView, type Review, type SaveFeedback } from "./review-view";
import { showView, useAgentLocation } from "./use-view";

const EMPTY_SAVED_FAULTS = [] as const;

export function AgentFlow() {
  const { hydrated, state, dispatch } = useGuestPractice();
  const location = useAgentLocation();
  const [agent, setAgent] = useState<AgentName>("ChatGPT");
  const [edit, setEdit] = useState<{ base: string | null; text: string }>();
  const [pasted, setPasted] = useState("");
  const [failure, setFailure] = useState<ParseFailure | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedback | null>(null);
  const [queueIds, setQueueIds] = useState<readonly string[]>([]);

  const context = useMemo(() => buildAgentContext(state), [state]);
  const message = useMemo(() => buildAgentMessage(context), [context]);
  // Si cambian los hechos, una edición anterior deja de valer.
  const draft = edit?.base === message ? edit.text : null;
  const savedFaults = state.agentFaults ?? EMPTY_SAVED_FAULTS;
  const savedIds = useMemo(
    () => new Set(savedFaults.map((fault) => fault.id)),
    [savedFaults],
  );

  if (!hydrated) {
    return (
      <div className="layout">
        <section className="intro">
          <div className="kicker">Conversación opcional</div>
          <RouteHeading>Cargando…</RouteHeading>
        </section>
        <section className="sheet">
          <p className="small">Recuperando tus hechos guardados.</p>
        </section>
      </div>
    );
  }

  const evaluatedSaved = listEvaluatedAgentFaults(savedFaults, new Date());
  const dueCount = evaluatedSaved.filter(
    (item) => item.dueState === "overdue" || item.dueState === "due_today",
  ).length;

  function read(text: string, origin: SummaryOrigin) {
    const result = parseSummary(text);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    // Los identificadores son estables: volver a pegar conserva la selección.
    const ids = new Set(result.faults.map((fault) => fault.id));
    setChosen((previous) => new Set([...previous].filter((id) => ids.has(id))));
    setReview({ origin, result });
    setSaveFeedback(null);
    setFailure(null);
    showView("revisar");
  }

  function toggle(id: string) {
    setSaveFeedback(null);
    setChosen((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  async function handleSave(practiceNow: boolean) {
    if (review === null || saving) {
      return;
    }
    const picked = getChosenFaults(
      review.result.faults,
      chosen,
      context.facts,
      review.origin,
    );
    if (picked.length === 0) {
      return;
    }

    const beforeIds = new Set((state.agentFaults ?? []).map((item) => item.id));
    setSaving(true);
    setSaveFeedback(null);

    let result: TransitionResult;
    try {
      result = await dispatch({ type: "SAVE_AGENT_FAULTS", faults: picked });
    } catch {
      setSaving(false);
      setSaveFeedback({
        kind: "error",
        message: "No pudimos guardar tu selección. Inténtalo de nuevo.",
      });
      return;
    }

    setSaving(false);
    if (!result.valid) {
      const errorMessage =
        result.reason === "agent_faults_limit"
          ? `Alcanzaste el límite de ${MAX_SAVED_AGENT_FAULTS} fallos guardados. Borra alguno antes de añadir más.`
          : result.reason === "storage_busy"
            ? "Otra pestaña está guardando. Inténtalo de nuevo."
            : "No pudimos guardar tu selección. Inténtalo de nuevo.";
      setSaveFeedback({ kind: "error", message: errorMessage });
      return;
    }

    const alreadySaved = picked.filter((item) => beforeIds.has(item.id)).length;
    const added = picked.length - alreadySaved;

    if (practiceNow) {
      const ids = picked.map((item) => item.id);
      setQueueIds(ids);
      showView("repasar", ids[0]);
      return;
    }

    setSaveFeedback({ kind: "saved", added, alreadySaved });
  }

  function handleRecordReview(input: {
    readonly faultId: string;
    readonly submissionId: string;
    readonly answer: string;
    readonly maxSupportSeen: SupportLevelId;
  }): Promise<TransitionResult> {
    return dispatch({
      type: "RECORD_AGENT_FAULT_REVIEW",
      faultId: input.faultId,
      submissionId: input.submissionId,
      answer: input.answer,
      maxSupportSeen: input.maxSupportSeen,
    });
  }

  function handleDeleteFault(faultId: string): Promise<TransitionResult> {
    return dispatch({ type: "DELETE_AGENT_FAULT", faultId });
  }

  function handleClearFaults(): Promise<TransitionResult> {
    return dispatch({ type: "CLEAR_AGENT_FAULTS" });
  }

  const back = () => showView("preparar");
  const paste = () => showView("pegar");
  const openSaved = () => {
    setQueueIds([]);
    showView("repasar");
  };
  const openFault = (faultId: string, queue?: readonly string[]) => {
    if (queue !== undefined) {
      setQueueIds(queue);
    }
    showView("repasar", faultId);
  };

  if (location.view === "repasar") {
    return (
      <PracticeAgentView
        faults={savedFaults}
        context={context}
        activeFaultId={location.faultId}
        queueIds={queueIds}
        onRecordReview={handleRecordReview}
        onDeleteFault={handleDeleteFault}
        onClearFaults={handleClearFaults}
        onSelectFault={openFault}
        onShowList={openSaved}
        onPaste={paste}
        onExample={() => read(EXAMPLE_SUMMARY, "ejemplo")}
        onBack={back}
      />
    );
  }

  if (location.view === "revisar" && review !== null) {
    return (
      <ReviewView
        review={review}
        context={context}
        chosen={chosen}
        savedIds={savedIds}
        saveFeedback={saveFeedback}
        saving={saving}
        onToggle={toggle}
        onSave={(practiceNow) => void handleSave(practiceNow)}
        onOpenSaved={openSaved}
        onPaste={paste}
        onBack={back}
      />
    );
  }

  if (location.view !== "preparar") {
    return (
      <PasteView
        text={pasted}
        failure={failure}
        onText={setPasted}
        onRead={() => read(pasted, "pegado")}
        onBack={back}
      />
    );
  }

  return (
    <PrepareView
      state={state}
      context={context}
      message={message}
      draft={draft}
      agent={agent}
      savedCount={savedFaults.length}
      dueCount={dueCount}
      onDraft={(text) =>
        setEdit(text === null ? undefined : { base: message, text })
      }
      onAgent={setAgent}
      onPaste={paste}
      onExample={() => read(EXAMPLE_SUMMARY, "ejemplo")}
      onOpenSaved={openSaved}
    />
  );
}
