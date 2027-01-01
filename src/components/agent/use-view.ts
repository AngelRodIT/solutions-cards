"use client";

import { useSyncExternalStore } from "react";

export type AgentView = "preparar" | "pegar" | "revisar";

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

function readView(): AgentView {
  const hash = window.location.hash;
  return hash === "#pegar" ? "pegar" : hash === "#revisar" ? "revisar" : "preparar";
}

export function showView(view: AgentView): void {
  const url =
    view === "preparar" ? window.location.pathname : `#${view}`;
  window.history.pushState(null, "", url);
  window.scrollTo(0, 0);
  listeners.forEach((listener) => listener());
}

export function useAgentView(): AgentView {
  return useSyncExternalStore(subscribe, readView, () => "preparar");
}
