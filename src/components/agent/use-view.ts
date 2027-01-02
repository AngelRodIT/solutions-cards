"use client";

import { useMemo, useSyncExternalStore } from "react";

export type AgentView = "preparar" | "pegar" | "revisar" | "repasar";

export interface AgentLocation {
  readonly view: AgentView;
  readonly faultId?: string;
}

// Las vistas viven en el fragmento: «Atrás» funciona y no se pide nada al servidor.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  window.addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
    window.removeEventListener("hashchange", listener);
  };
}

function readHash(): string {
  return window.location.hash;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseAgentHash(hash: string): AgentLocation {
  if (hash === "#pegar") {
    return { view: "pegar" };
  }
  if (hash === "#revisar") {
    return { view: "revisar" };
  }
  if (hash === "#repasar") {
    return { view: "repasar" };
  }
  if (hash.startsWith("#repasar=")) {
    const faultId = safeDecode(hash.slice("#repasar=".length)).trim();
    return faultId.length > 0
      ? { view: "repasar", faultId }
      : { view: "repasar" };
  }
  return { view: "preparar" };
}

export function showView(view: AgentView, faultId?: string): void {
  const url =
    view === "preparar"
      ? window.location.pathname
      : view === "repasar" && faultId
        ? `#repasar=${encodeURIComponent(faultId)}`
        : `#${view}`;
  window.history.pushState(null, "", url);
  window.scrollTo(0, 0);
  listeners.forEach((listener) => listener());
}

export function useAgentLocation(): AgentLocation {
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  return useMemo(() => parseAgentHash(hash), [hash]);
}
