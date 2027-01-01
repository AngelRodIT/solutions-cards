"use client";

import { useSyncExternalStore } from "react";
import {
  GUEST_STORAGE_KEY,
  checkStorageAvailability,
  createEmptyGuestState,
  executeAtomicGuestTransition,
  readGuestStoreMemory,
  transitionGuestState,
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
}

const SERVER_SNAPSHOT: GuestStoreSnapshot = Object.freeze({
  hydrated: false,
  state: createEmptyGuestState(),
  recoveryNotice: null,
  deletedNotice: false,
  storageUnavailable: false,
});

/** Lo que se teclea o se abre se ve al momento, antes de que termine de guardarse. */
const IMMEDIATE_ACTIONS: ReadonlySet<GuestAction["type"]> = new Set([
  "UPDATE_DRAFT",
  "UPDATE_CV_PAGE_TEXT",
  "UPDATE_GUIDED_ANSWER",
  "UPDATE_VACANCY",
  "CHANGE_SUPPORT",
]);

const listeners = new Set<() => void>();
let memory: GuestStoreMemory | null = null;
let clientSnapshot: GuestStoreSnapshot | null = null;
const pendingImmediate: GuestAction[] = [];
let deletedNotice = false;
let storageUnavailable = false;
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
  const state = pendingImmediate.reduce((acc, action) => {
    const result = transitionGuestState(acc, action);
    return result.valid ? result.state : acc;
  }, current.state);
  return {
    hydrated: true,
    state,
    recoveryNotice: current.recoveryNotice,
    deletedNotice,
    storageUnavailable,
  };
}

function ensureMemory(): GuestStoreMemory {
  if (memory === null) {
    const storage = getBrowserStorage();
    storageUnavailable = !checkStorageAvailability(storage);
    memory = readGuestStoreMemory(storageUnavailable ? null : storage);
  }
  return memory;
}

function emitChange(): void {
  clientSnapshot = buildSnapshot(ensureMemory());
  for (const listener of listeners) {
    listener();
  }
}

function syncWithStorage(): void {
  const current = ensureMemory();
  const storage = getBrowserStorage();
  if (storageUnavailable || storage === null) {
    return;
  }
  const next = readGuestStoreMemory(storage);
  if (next.raw !== current.raw) {
    memory = next;
    deletedNotice = false;
    emitChange();
  }
}

export function getLatestGuestState(): GuestPracticeState {
  syncWithStorage();
  return getClientSnapshot().state;
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key === null || event.key === GUEST_STORAGE_KEY) {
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

export function dispatchGuestAction(
  action: GuestAction,
): Promise<TransitionResult> {
  const immediate = IMMEDIATE_ACTIONS.has(action.type);
  if (immediate) {
    pendingImmediate.push(action);
    emitChange();
  }

  const run = writeQueue.then(async () => {
    try {
      const outcome = await executeAtomicGuestTransition(
        getBrowserStorage(),
        ensureMemory(),
        action,
      );
      memory = {
        state: outcome.state,
        raw: outcome.raw,
        recoveryNotice: outcome.recoveryNotice,
      };
      storageUnavailable = outcome.storageUnavailable;
      if (outcome.result.valid) {
        deletedNotice = action.type === "CLEAR_ALL_DATA";
      }
      return outcome.result;
    } finally {
      if (immediate) {
        pendingImmediate.shift();
        emitChange();
      } else {
        // Después de que quien llamó navegue: si no, la pantalla anterior redirige antes.
        setTimeout(emitChange, 0);
      }
    }
  });
  writeQueue = run.catch(() => undefined);
  return run;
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
