import {
  GUEST_STORAGE_KEY,
  checkStorageAvailability,
  clearGuestState,
  loadGuestState,
  saveGuestState,
  type StorageLike,
} from "./storage.ts";
import { transitionGuestState, type TransitionDeps } from "./machine.ts";
import type {
  GuestAction,
  GuestPracticeState,
  TransitionResult,
} from "./types.ts";

export const GUEST_STORAGE_LOCK_NAME = "solutions-cards.guest-session.lock";
export const GUEST_STORAGE_LEASE_KEY = "solutions-cards.guest-session.__lock__";
const LEASE_MS = 1000;
const LEASE_SETTLE_MS = 12;
const LEASE_RETRY_MS = 25;
const MAX_ATTEMPTS = 60;

export interface WebLocksLike {
  request<T>(name: string, callback: () => T): Promise<T>;
}

export type RecoveryNotice = "corrupt" | "incompatible_version" | null;

/** Lo que una pestaña sabe del almacenamiento tras su última lectura o escritura. */
export interface GuestStoreMemory {
  readonly state: GuestPracticeState;
  readonly raw: string | null | undefined;
  readonly recoveryNotice: RecoveryNotice;
}

export interface AtomicTransitionOutcome extends GuestStoreMemory {
  readonly result: TransitionResult;
  readonly storageUnavailable: boolean;
}

export interface AtomicTransitionOptions {
  /** `null` fuerza el respaldo sin Web Locks. */
  readonly locks?: WebLocksLike | null;
  readonly deps?: TransitionDeps;
  readonly ownerId?: string;
  /** Solo para pruebas: intercala una escritura justo antes de guardar. */
  readonly beforeWrite?: () => void;
}

function readRaw(storage: StorageLike): string | null | undefined {
  try {
    return storage.getItem(GUEST_STORAGE_KEY);
  } catch {
    return undefined;
  }
}

export function readGuestStoreMemory(
  storage: StorageLike | null,
): GuestStoreMemory {
  const loaded = loadGuestState(storage);
  return {
    state: loaded.state,
    raw: storage === null ? undefined : readRaw(storage),
    recoveryNotice:
      loaded.status === "corrupt" || loaded.status === "incompatible_version"
        ? loaded.status
        : null,
  };
}

function applyInMemory(
  memory: GuestStoreMemory,
  action: GuestAction,
  deps: TransitionDeps | undefined,
): AtomicTransitionOutcome {
  const result = transitionGuestState(memory.state, action, deps);
  return {
    result,
    state: result.state,
    raw: memory.raw,
    recoveryNotice: memory.recoveryNotice,
    storageUnavailable: true,
  };
}

/** Devuelve null si otra pestaña escribió entre la lectura y el guardado. */
function readApplyWrite(
  storage: StorageLike,
  memory: GuestStoreMemory,
  action: GuestAction,
  options: AtomicTransitionOptions,
): AtomicTransitionOutcome | null {
  const raw = readRaw(storage);
  // Si nadie escribió desde la última vez, la memoria es tan nueva o más que el disco.
  const current = raw === memory.raw ? memory : readGuestStoreMemory(storage);
  const result = transitionGuestState(current.state, action, options.deps);
  const clearing = action.type === "CLEAR_ALL_DATA";

  if (!clearing && (!result.valid || result.state === current.state)) {
    return { ...current, result, storageUnavailable: false };
  }

  options.beforeWrite?.();
  if (readRaw(storage) !== raw) {
    return null;
  }

  const written = clearing
    ? clearGuestState(storage)
    : saveGuestState(storage, result.state);
  return {
    result,
    state: result.state,
    raw: written ? readRaw(storage) : raw,
    recoveryNotice: written || clearing ? null : current.recoveryNotice,
    storageUnavailable: !written,
  };
}

function busy(memory: GuestStoreMemory): AtomicTransitionOutcome {
  return {
    ...memory,
    result: {
      state: memory.state,
      valid: false,
      reason: "storage_busy",
      lastValidStep: memory.state.step,
    },
    storageUnavailable: false,
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readLease(
  storage: StorageLike,
): { readonly ownerId: string; readonly expiresAt: number } | null {
  try {
    const parsed = JSON.parse(
      storage.getItem(GUEST_STORAGE_LEASE_KEY) ?? "null",
    ) as { ownerId?: unknown; expiresAt?: unknown } | null;
    return typeof parsed?.ownerId === "string" &&
      typeof parsed.expiresAt === "number"
      ? { ownerId: parsed.ownerId, expiresAt: parsed.expiresAt }
      : null;
  } catch {
    return null;
  }
}

/**
 * Respaldo sin Web Locks: un turno en localStorage que se confirma tras una
 * pausa, para que dos pestañas que lo pidan a la vez no lo den ambas por suyo.
 */
async function withLease(
  storage: StorageLike,
  ownerId: string,
  critical: () => AtomicTransitionOutcome | null,
): Promise<AtomicTransitionOutcome | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const holder = readLease(storage);
    if (holder === null || holder.expiresAt <= Date.now()) {
      try {
        storage.setItem(
          GUEST_STORAGE_LEASE_KEY,
          JSON.stringify({ ownerId, expiresAt: Date.now() + LEASE_MS }),
        );
      } catch {
        // Sin sitio ni para el turno: queda la comprobación previa a guardar.
        return critical();
      }
      await wait(LEASE_SETTLE_MS);
      if (readLease(storage)?.ownerId === ownerId) {
        try {
          const outcome = critical();
          if (outcome !== null) {
            return outcome;
          }
        } finally {
          storage.removeItem(GUEST_STORAGE_LEASE_KEY);
        }
      }
    }
    await wait(LEASE_RETRY_MS);
  }
  return null;
}

function browserLocks(): WebLocksLike | null {
  return typeof navigator !== "undefined" && navigator.locks !== undefined
    ? (navigator.locks as unknown as WebLocksLike)
    : null;
}

/**
 * Lee, aplica la acción sobre lo último guardado y escribe sin que otra pestaña
 * pueda intercalarse.
 */
export async function executeAtomicGuestTransition(
  storage: StorageLike | null,
  memory: GuestStoreMemory,
  action: GuestAction,
  options: AtomicTransitionOptions = {},
): Promise<AtomicTransitionOutcome> {
  if (storage === null || !checkStorageAvailability(storage)) {
    return applyInMemory(memory, action, options.deps);
  }

  const critical = () => readApplyWrite(storage, memory, action, options);
  const locks =
    options.locks !== undefined ? options.locks : browserLocks();

  if (locks !== null) {
    let entered = false;
    try {
      const outcome = await locks.request(GUEST_STORAGE_LOCK_NAME, () => {
        entered = true;
        return critical() ?? critical();
      });
      return outcome ?? busy(memory);
    } catch (error) {
      if (entered) {
        throw error;
      }
    }
  }

  const ownerId =
    options.ownerId ?? `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return (await withLease(storage, ownerId, critical)) ?? busy(memory);
}
