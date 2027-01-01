"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getRouteForStep, getUnfinishedCycleInfo } from "@/lib/practice";
import { findSkillBySlug, type SkillSlug } from "@/lib/skills";
import { useGuestPractice } from "./guest-store";

interface ConfirmPanelProps {
  readonly title: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly children: ReactNode;
  readonly extra?: ReactNode;
}

/** Aviso previo a perder trabajo. Toma el foco para no quedar fuera de la vista. */
export function ConfirmPanel({
  title,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
  extra,
}: ConfirmPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(null);

  function cancel() {
    const opener = openerRef.current;
    onCancel();
    if (opener instanceof HTMLElement && opener.isConnected) {
      opener.focus();
    }
  }

  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement)) {
      openerRef.current = document.activeElement;
    }
    panelRef.current?.focus({ preventScroll: true });
    panelRef.current?.scrollIntoView({ block: "nearest" });
  }, [title]);

  return (
    <div
      ref={panelRef}
      className="confirm-panel"
      role="alertdialog"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          cancel();
        }
      }}
    >
      <div>
        <strong>{title}</strong>
        <p className="small">{children}</p>
      </div>
      <div className="row">
        <button type="button" className="danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
        {extra}
        <button type="button" className="secondary" onClick={cancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Empieza una habilidad y, si hay un ciclo a medias, avisa antes de dejarlo. */
export function useStartSkill(): {
  readonly startSkill: (skill: SkillSlug) => void;
  readonly abandonPanel: ReactNode;
} {
  const router = useRouter();
  const { state, dispatch } = useGuestPractice();
  const [pendingSkill, setPendingSkill] = useState<SkillSlug | null>(null);

  async function start(skill: SkillSlug, confirmed: boolean) {
    const result = await dispatch({
      type: "SELECT_SKILL",
      skill,
      abandonUnfinishedCycle: confirmed,
    });
    if (result.valid) {
      setPendingSkill(null);
      router.push("/practica");
    } else if (
      result.reason === "active_draft_exists" ||
      result.reason === "unfinished_cycle_exists"
    ) {
      setPendingSkill(skill);
    } else if (result.reason === "facts_incomplete") {
      router.push("/hechos");
    }
  }

  const info = getUnfinishedCycleInfo(state);
  const abandonPanel =
    pendingSkill !== null && info !== null ? (
      <ConfirmPanel
        title={
          info.hasDraft
            ? "Tienes un borrador sin enviar"
            : "Tienes un ciclo a medias"
        }
        confirmLabel={
          info.hasDraft
            ? "Descartar borrador y empezar"
            : "Abandonar ciclo y empezar"
        }
        onConfirm={() => void start(pendingSkill, true)}
        onCancel={() => setPendingSkill(null)}
        extra={
          <Link className="secondary" href={getRouteForStep(state.step)}>
            Seguir con mi práctica
          </Link>
        }
      >
        En «{findSkillBySlug(info.skill)?.title ?? info.skill}»:{" "}
        {info.pendingSummaryEs} Si empiezas «
        {findSkillBySlug(pendingSkill)?.title ?? pendingSkill}», dejas este
        ciclo.
      </ConfirmPanel>
    ) : null;

  return {
    startSkill: (skill) => void start(skill, false),
    abandonPanel,
  };
}
