"use client";

import { useSyncExternalStore } from "react";
import {
  GUEST_STORAGE_KEY,
  applyTypedAction,
  checkStorageAvailability,
  createEmptyGuestState,
  executeAtomicGuestTransition,
  isTypedAction,
  isTypedTextKey,
  openGuestStore,
  readGuestStoreMemory,
  replaceStoredGuestState,
  type AtomicTransitionOutcome,
  type GuestAction,
  type GuestPracticeState,
  type GuestStoreMemory,
  type RecoveryNotice,
  type TransitionResult,
} from "@/lib/practice";

export type { RecoveryNotice };

export interface GuestStoreSnapshot {
  readonly hydrated: boolean;
  readonly state: GuestPracticeState;
  readonly recoveryNotice: RecoveryNotice;
  readonly deletedNotice: boolean;
  readonly storageUnavailable: boolean;
  /** Algo recién tecleado no se aplicó porque otra pestaña lo reemplazó. */
  readonly replacedNotice: boolean;
}

const SERVER_SNAPSHOT: GuestStoreSnapshot = Object.freeze({
  hydrated: false,
  state: createEmptyGuestState(),
  recoveryNotice: null,
  deletedNotice: false,
  storageUnavailable: false,
  replacedNotice: false,
});

const listeners = new Set<() => void>();
let memory: GuestStoreMemory | null = null;
let clientSnapshot: GuestStoreSnapshot | null = null;
let deletedNotice = false;
let storageUnavailable = false;
let replacedNotice = false;
let writeQueue: Promise<unknown> = Promise.resolve();
let storageListenerAttached = false;

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function buildSnapshot(current: GuestStoreMemory): GuestStoreSnapshot {
  return {
    hydrated: true,
    state: current.state,
    recoveryNotice: current.recoveryNotice,
    deletedNotice,
    storageUnavailable: storageUnavailable || current.unsaved,
    replacedNotice,
  };
}

function ensureMemory(): GuestStoreMemory {
  if (memory === null) {
    const storage = getBrowserStorage();
    // Sin cuota no se puede escribir, pero lo guardado se sigue leyendo.
    storageUnavailable = !checkStorageAvailability(storage);
    memory = openGuestStore(storage);
  }
  return memory;
}

function emitChange(): void {
  clientSnapshot = buildSnapshot(ensureMemory());
  for (const listener of listeners) {
    listener();
  }
}

function adopt(outcome: AtomicTransitionOutcome, cleared = false): void {
  memory = {
    state: outcome.state,
    raw: outcome.raw,
    recoveryNotice: outcome.recoveryNotice,
    unsaved: outcome.unsaved,
    typedKeys: outcome.typedKeys,
    generation: outcome.generation,
  };
  storageUnavailable = outcome.storageUnavailable;
  if (outcome.result.valid) {
    deletedNotice = cleared;
  }
}

/** Relee si otra pestaña guardó o tecleó algo. */
function syncWithStorage(): void {
  const current = ensureMemory();
  const storage = getBrowserStorage();
  if (storage === null) {
    return;
  }
  const next = readGuestStoreMemory(storage);
  if (next.raw === undefined) {
    return;
  }
  const savedElsewhere = next.raw !== current.raw;
  if (!savedElsewhere && current.unsaved) {
    return;
  }
  memory = next;
  if (
    savedElsewhere ||
    JSON.stringify(next.state) !== JSON.stringify(current.state)
  ) {
    if (savedElsewhere) {
      deletedNotice = false;
    }
    emitChange();
  }
}

export function getLatestGuestState(): GuestPracticeState {
  syncWithStorage();
  return ensureMemory().state;
}

function handleStorageEvent(event: StorageEvent): void {
  if (
    event.key === null ||
    event.key === GUEST_STORAGE_KEY ||
    isTypedTextKey(event.key)
  ) {
    syncWithStorage();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  if (typeof window !== "undefined" && !storageListenerAttached) {
    window.addEventListener("storage", handleStorageEvent);
    storageListenerAttached = true;
  }

  return () => {
    listeners.delete(listener);
    if (
      listeners.size === 0 &&
      typeof window !== "undefined" &&
      storageListenerAttached
    ) {
      window.removeEventListener("storage", handleStorageEvent);
      storageListenerAttached = false;
    }
  };
}

function getClientSnapshot(): GuestStoreSnapshot {
  clientSnapshot ??= buildSnapshot(ensureMemory());
  return clientSnapshot;
}

function getServerSnapshot(): GuestStoreSnapshot {
  return SERVER_SNAPSHOT;
}

/** Serializa las escrituras de esta pestaña. */
function enqueue(
  write: () => Promise<AtomicTransitionOutcome>,
  cleared = false,
): Promise<TransitionResult> {
  const run = writeQueue.then(async () => {
    const outcome = await write();
    adopt(outcome, cleared);
    // Después de que quien llamó navegue: si no, la pantalla anterior redirige antes.
    setTimeout(() => {
      // Otra pestaña pudo teclear mientras se guardaba.
      syncWithStorage();
      emitChange();
    }, 0);
    return outcome.result;
  });
  writeQueue = run.catch(() => undefined);
  return run;
}

export function dispatchGuestAction(
  action: GuestAction,
): Promise<TransitionResult> {
  if (isTypedAction(action)) {
    // Sin cola ni turno: lo que se ve escrito ya está guardado.
    const outcome = applyTypedAction(
      getBrowserStorage(),
      ensureMemory(),
      action,
    );
    adopt(outcome);
    // Rechazar algo tecleado solo pasa si otra pestaña cambió lo que había.
    replacedNotice ||= !outcome.result.valid;
    emitChange();
    return Promise.resolve(outcome.result);
  }
  return enqueue(
    () =>
      executeAtomicGuestTransition(getBrowserStorage(), ensureMemory(), action),
    action.type === "CLEAR_ALL_DATA",
  );
}

/**
 * Sustituye toda la preparación de este navegador de forma atómica. Con
 * `expectedStateToken` solo si nada cambió desde que la persona confirmó.
 */
export function replaceGuestState(
  next: GuestPracticeState,
  options: { readonly expectedStateToken?: string } = {},
): Promise<TransitionResult> {
  return enqueue(() =>
    replaceStoredGuestState(getBrowserStorage(), next, options),
  );
}

export function dismissReplacedNotice(): void {
  replacedNotice = false;
  emitChange();
}

export function clearAllGuestData(): Promise<TransitionResult> {
  return dispatchGuestAction({ type: "CLEAR_ALL_DATA" });
}

export function useGuestPractice(): GuestStoreSnapshot & {
  readonly dispatch: typeof dispatchGuestAction;
  readonly clearAllData: typeof clearAllGuestData;
} {
  const snapshot = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );

  return {
    ...snapshot,
    dispatch: dispatchGuestAction,
    clearAllData: clearAllGuestData,
  };
}
