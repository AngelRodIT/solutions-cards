"use client";

import { useSyncExternalStore } from "react";
import {
  GUEST_STORAGE_KEY,
  checkStorageAvailability,
  clearGuestState,
  createEmptyGuestState,
  loadGuestState,
  saveGuestState,
  transitionGuestState,
  type GuestAction,
  type GuestPracticeState,
  type TransitionResult,
} from "@/lib/practice";

export type RecoveryNotice = "corrupt" | "incompatible_version" | null;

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

const listeners = new Set<() => void>();
let clientSnapshot: GuestStoreSnapshot | null = null;
let lastKnownRawStorage: string | null | undefined = undefined;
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

function readRawStorageKey(storage: Storage | null): string | null | undefined {
  if (storage === null) {
    return undefined;
  }
  try {
    return storage.getItem(GUEST_STORAGE_KEY);
  } catch {
    return undefined;
  }
}

function readFreshClientSnapshot(deletedNotice = false): GuestStoreSnapshot {
  const storage = getBrowserStorage();
  const available = checkStorageAvailability(storage);

  if (!available) {
    lastKnownRawStorage = undefined;
    return {
      hydrated: true,
      state: createEmptyGuestState(),
      recoveryNotice: null,
      deletedNotice: false,
      storageUnavailable: true,
    };
  }

  lastKnownRawStorage = readRawStorageKey(storage);
  const loaded = loadGuestState(storage);

  if (loaded.status === "corrupt" || loaded.status === "incompatible_version") {
    return {
      hydrated: true,
      state: loaded.state,
      recoveryNotice: loaded.status,
      deletedNotice: false,
      storageUnavailable: false,
    };
  }

  return {
    hydrated: true,
    state: loaded.state,
    recoveryNotice: null,
    deletedNotice,
    storageUnavailable: false,
  };
}

function syncSnapshotWithStorageIfExternalChange(): GuestStoreSnapshot {
  const storage = getBrowserStorage();
  if (clientSnapshot === null) {
    clientSnapshot = readFreshClientSnapshot(false);
    return clientSnapshot;
  }
  const currentRaw = readRawStorageKey(storage);
  if (currentRaw !== undefined && currentRaw !== lastKnownRawStorage) {
    clientSnapshot = readFreshClientSnapshot(false);
    emitChange();
  }
  return clientSnapshot;
}

function ensureClientSnapshot(): GuestStoreSnapshot {
  if (clientSnapshot === null) {
    clientSnapshot = readFreshClientSnapshot(false);
  }
  return clientSnapshot;
}

export function getLatestGuestState(): GuestPracticeState {
  return syncSnapshotWithStorageIfExternalChange().state;
}

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key === null || event.key === GUEST_STORAGE_KEY) {
    clientSnapshot = readFreshClientSnapshot(false);
    emitChange();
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
  return ensureClientSnapshot();
}

function getServerSnapshot(): GuestStoreSnapshot {
  return SERVER_SNAPSHOT;
}

export function dispatchGuestAction(action: GuestAction): TransitionResult {
  const current = syncSnapshotWithStorageIfExternalChange();
  const result = transitionGuestState(current.state, action);
  const storage = getBrowserStorage();

  if (action.type === "CLEAR_ALL_DATA") {
    const cleared = clearGuestState(storage);
    lastKnownRawStorage = cleared ? null : readRawStorageKey(storage);
    clientSnapshot = {
      hydrated: true,
      state: result.state,
      recoveryNotice: null,
      deletedNotice: true,
      storageUnavailable: !cleared || current.storageUnavailable,
    };
    emitChange();
    return result;
  }

  if (result.valid) {
    if (result.state === current.state) {
      return result;
    }
    const saved = saveGuestState(storage, result.state);
    if (saved) {
      lastKnownRawStorage = readRawStorageKey(storage);
    }
    clientSnapshot = {
      hydrated: true,
      state: result.state,
      recoveryNotice: null,
      deletedNotice: false,
      storageUnavailable: !saved,
    };
    emitChange();
  }

  return result;
}

export function clearAllGuestData(): void {
  dispatchGuestAction({ type: "CLEAR_ALL_DATA" });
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
