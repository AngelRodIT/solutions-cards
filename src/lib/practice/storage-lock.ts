import {
  GUEST_STORAGE_KEY,
  checkStorageAvailability,
  clearGuestState,
  loadGuestState,
  saveGuestState,
  type StorageLike,
} from "./storage.ts";
import { transitionGuestState, type TransitionDeps } from "./machine.ts";
import type { GuestAction, GuestPracticeState, TransitionResult } from "./types.ts";

export const GUEST_STORAGE_LOCK_NAME = "solutions-cards.guest-session.lock";
export const GUEST_STORAGE_LEASE_KEY = "solutions-cards.guest-session.__lock__";
const DEFAULT_LEASE_MS = 2500;
const MAX_FALLBACK_RETRIES = 6;

export interface WebLocksLike {
  request<T>(
    name: string,
    options: { readonly mode?: "exclusive" | "shared" },
    callback: () => Promise<T> | T,
  ): Promise<T>;
}

export interface AtomicStorageHooks {
  /**
   * Hook de prueba para simular escrituras concurrentes de otra pestaña
   * justo entre la lectura/verificación y la escritura final.
   */
  readonly beforeWrite?: (attemptIndex: number) => void;
}

export interface AtomicTransitionOptions {
  readonly locks?: WebLocksLike | null;
  readonly deps?: TransitionDeps;
  readonly nowMs?: () => number;
  readonly leaseMs?: number;
  readonly ownerId?: string;
  readonly maxRetries?: number;
  readonly hooks?: AtomicStorageHooks;
}

export interface AtomicTransitionOutcome {
  readonly result: TransitionResult;
  readonly saved: boolean;
  readonly cleared: boolean;
  readonly storageUnavailable: boolean;
  readonly recoveryNotice: "corrupt" | "incompatible_version" | null;
  readonly rawAfter: string | null | undefined;
  readonly lockMode: "web-locks" | "lease-cas" | "memory-only";
  readonly retries: number;
}

interface LeaseRecord {
  readonly ownerId: string;
  readonly expiresAt: number;
}

function readRaw(storage: StorageLike | null): string | null | undefined {
  if (storage === null) {
    return undefined;
  }
  try {
    return storage.getItem(GUEST_STORAGE_KEY);
  } catch {
    return undefined;
  }
}

function readLease(storage: StorageLike): LeaseRecord | null {
  try {
    const raw = storage.getItem(GUEST_STORAGE_LEASE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as { ownerId?: unknown }).ownerId === "string" &&
      typeof (parsed as { expiresAt?: unknown }).expiresAt === "number"
    ) {
      return parsed as LeaseRecord;
    }
    return null;
  } catch {
    return null;
  }
}

function tryAcquireLease(
  storage: StorageLike,
  ownerId: string,
  nowMs: () => number,
  leaseMs: number,
): boolean {
  const now = nowMs();
  const existing = readLease(storage);
  if (existing !== null && existing.ownerId !== ownerId && existing.expiresAt > now) {
    return false;
  }
  const nextLease: LeaseRecord = {
    ownerId,
    expiresAt: now + leaseMs,
  };
  try {
    storage.setItem(GUEST_STORAGE_LEASE_KEY, JSON.stringify(nextLease));
    const verified = readLease(storage);
    return verified !== null && verified.ownerId === ownerId;
  } catch {
    return false;
  }
}

function releaseLease(storage: StorageLike, ownerId: string): void {
  try {
    const current = readLease(storage);
    if (current !== null && current.ownerId === ownerId) {
      storage.removeItem(GUEST_STORAGE_LEASE_KEY);
    }
  } catch {
    // Ignore release errors when storage is restricted
  }
}

function waitMicroDelay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function defaultOwnerId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function executeInCriticalSection(
  storage: StorageLike,
  action: GuestAction,
  deps: TransitionDeps | undefined,
  beforeWrite: ((attemptIndex: number) => void) | undefined,
  attemptIndex: number,
  requireUnchangedBeforeWrite: boolean,
):
  | { readonly conflict: true }
  | {
      readonly conflict: false;
      readonly result: TransitionResult;
      readonly saved: boolean;
      readonly cleared: boolean;
      readonly recoveryNotice: "corrupt" | "incompatible_version" | null;
      readonly rawAfter: string | null | undefined;
    } {
  const rawBefore = readRaw(storage);
  const loaded = loadGuestState(storage);
  const recoveryNotice: "corrupt" | "incompatible_version" | null =
    loaded.status === "corrupt" || loaded.status === "incompatible_version"
      ? loaded.status
      : null;

  const result = transitionGuestState(loaded.state, action, deps);

  if (action.type === "CLEAR_ALL_DATA") {
    beforeWrite?.(attemptIndex);
    if (requireUnchangedBeforeWrite && readRaw(storage) !== rawBefore) {
      return { conflict: true };
    }
    const cleared = clearGuestState(storage);
    return {
      conflict: false,
      result,
      saved: false,
      cleared,
      recoveryNotice: null,
      rawAfter: cleared ? null : readRaw(storage),
    };
  }

  if (!result.valid || result.state === loaded.state) {
    return {
      conflict: false,
      result,
      saved: false,
      cleared: false,
      recoveryNotice,
      rawAfter: rawBefore,
    };
  }

  beforeWrite?.(attemptIndex);
  if (requireUnchangedBeforeWrite && readRaw(storage) !== rawBefore) {
    return { conflict: true };
  }

  const saved = saveGuestState(storage, result.state);
  return {
    conflict: false,
    result,
    saved,
    cleared: false,
    recoveryNotice: saved ? null : recoveryNotice,
    rawAfter: saved ? readRaw(storage) : rawBefore,
  };
}

/**
 * Ejecuta lectura, verificación/transición y escritura en localStorage de forma atómica
 * entre pestañas usando Web Locks (`navigator.locks`) y respaldo con lease + CAS
 * cuando Web Locks no está disponible.
 */
export async function executeAtomicGuestTransition(
  storage: StorageLike | null,
  fallbackState: GuestPracticeState,
  action: GuestAction,
  options: AtomicTransitionOptions = {},
): Promise<AtomicTransitionOutcome> {
  if (storage === null || !checkStorageAvailability(storage)) {
    const result = transitionGuestState(fallbackState, action, options.deps);
    return {
      result,
      saved: false,
      cleared: false,
      storageUnavailable: true,
      recoveryNotice: null,
      rawAfter: undefined,
      lockMode: "memory-only",
      retries: 0,
    };
  }

  const locks =
    options.locks !== undefined
      ? options.locks
      : typeof navigator !== "undefined" &&
          navigator.locks !== undefined &&
          typeof navigator.locks.request === "function"
        ? (navigator.locks as unknown as WebLocksLike)
        : null;

  // Camino principal: Web Locks exclusivo por origen
  if (locks !== null) {
    try {
      const outcome = await locks.request(
        GUEST_STORAGE_LOCK_NAME,
        { mode: "exclusive" },
        () => {
          const step = executeInCriticalSection(
            storage,
            action,
            options.deps,
            options.hooks?.beforeWrite,
            0,
            false,
          );
          // requireUnchangedBeforeWrite=false, así que nunca devuelve conflict:true
          if (step.conflict) {
            throw new Error("Unexpected conflict inside exclusive Web Lock");
          }
          return step;
        },
      );

      return {
        result: outcome.result,
        saved: outcome.saved,
        cleared: outcome.cleared,
        storageUnavailable:
          action.type === "CLEAR_ALL_DATA"
            ? !outcome.cleared
            : outcome.result.valid &&
                outcome.result.state !== fallbackState &&
                !outcome.saved &&
                outcome.rawAfter === undefined,
        recoveryNotice: outcome.recoveryNotice,
        rawAfter: outcome.rawAfter,
        lockMode: "web-locks",
        retries: 0,
      };
    } catch {
      // Si el entorno restringe navigator.locks, degradar al respaldo lease + CAS
    }
  }

  // Respaldo sin Web Locks: lease en localStorage + verificación CAS antes de escribir
  const nowMs = options.nowMs ?? (() => Date.now());
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const ownerId = options.ownerId ?? defaultOwnerId();
  const maxRetries = options.maxRetries ?? MAX_FALLBACK_RETRIES;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const acquired = tryAcquireLease(storage, ownerId, nowMs, leaseMs);
    if (!acquired) {
      await waitMicroDelay(4 + attempt * 4);
      continue;
    }

    try {
      const step = executeInCriticalSection(
        storage,
        action,
        options.deps,
        options.hooks?.beforeWrite,
        attempt,
        true,
      );

      if (step.conflict) {
        continue;
      }

      return {
        result: step.result,
        saved: step.saved,
        cleared: step.cleared,
        storageUnavailable:
          action.type === "CLEAR_ALL_DATA" ? !step.cleared : false,
        recoveryNotice: step.recoveryNotice,
        rawAfter: step.rawAfter,
        lockMode: "lease-cas",
        retries: attempt,
      };
    } finally {
      releaseLease(storage, ownerId);
    }
  }

  // Si tras los reintentos otra pestaña siguió cambiando el estado, recargar sin sobrescribir
  const latest = loadGuestState(storage);
  return {
    result: {
      state: latest.state,
      valid: false,
      reason: "active_work_exists",
      lastValidStep: latest.state.step,
    },
    saved: false,
    cleared: false,
    storageUnavailable: false,
    recoveryNotice:
      latest.status === "corrupt" || latest.status === "incompatible_version"
        ? latest.status
        : null,
    rawAfter: readRaw(storage),
    lockMode: "lease-cas",
    retries: maxRetries,
  };
}
