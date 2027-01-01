"use client";

import { useMemo, useState } from "react";
import {
  EXAMPLE_SUMMARY,
  buildAgentContext,
  buildAgentMessage,
  parseSummary,
  type SummaryOrigin,
} from "@/lib/agent-handoff";
import { useGuestPractice } from "../guest-store";
import { RouteHeading } from "../route-heading";
import { PasteView, type ParseFailure } from "./paste-view";
import { PrepareView, type AgentName } from "./prepare-view";
import { ReviewView, type Review } from "./review-view";
import { showView, useAgentView } from "./use-view";

export function AgentFlow() {
  const { hydrated, state } = useGuestPractice();
  const view = useAgentView();
  const [agent, setAgent] = useState<AgentName>("ChatGPT");
  const [edit, setEdit] = useState<{ base: string | null; text: string }>();
  const [pasted, setPasted] = useState("");
  const [failure, setFailure] = useState<ParseFailure | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState(false);

  const context = useMemo(() => buildAgentContext(state), [state]);
  const message = useMemo(() => buildAgentMessage(context), [context]);
  // Si cambian los hechos, una edición anterior deja de valer.
  const draft = edit?.base === message ? edit.text : null;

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
    setKept(false);
    setFailure(null);
    showView("revisar");
  }

  function toggle(id: string) {
    setChosen((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  const back = () => showView("preparar");
  const paste = () => showView("pegar");

  if (view === "revisar" && review !== null) {
    return (
      <ReviewView
        review={review}
        context={context}
        chosen={chosen}
        kept={kept}
        onToggle={toggle}
        onKeep={() => setKept(true)}
        onPaste={paste}
        onBack={back}
      />
    );
  }

  if (view !== "preparar") {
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
      onDraft={(text) =>
        setEdit(text === null ? undefined : { base: message, text })
      }
      onAgent={setAgent}
      onPaste={paste}
      onExample={() => read(EXAMPLE_SUMMARY, "ejemplo")}
    />
  );
}
