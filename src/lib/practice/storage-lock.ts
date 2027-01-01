import {
  GUEST_STORAGE_KEY,
  deserializeGuestState,
  loadGuestState,
  saveGuestState,
  serializeGuestState,
  type StorageLike,
} from "./storage.ts";
import {
  getGuestStateReplaceToken,
  transitionGuestState,
  type TransitionDeps,
} from "./machine.ts";
import {
  TYPED_TEXT_KEYS,
  applyTypedText,
  clearTypedText,
  isTypedAction,
  pruneTypedText,
  writeTypedText,
  type TypedAction,
} from "./typed-text.ts";
import type {
  GuestAction,
  GuestPracticeState,
  InvalidTransitionReason,
  TransitionResult,
} from "./types.ts";

export const GUEST_STORAGE_LOCK_NAME = "solutions-cards.guest-session.lock";
export const GUEST_STORAGE_LEASE_KEY = "solutions-cards.guest-session.__lock__";
const LEASE_MS = 1000;
const LEASE_SETTLE_MS = 12;
const LEASE_RETRY_MS = 25;
const MAX_ATTEMPTS = 60;
const FENCE_DATABASE = "solutions-cards.guest-session.fence";
const FENCE_WAIT_MS = 1000;
const FENCE_POLL_MS = 4;
const FENCE_TIMEOUT_MS = 500;

export interface WebLocksLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/**
 * Huella de la última escritura, en un almacén coherente entre pestañas.
 * `localStorage` no lo es: Chrome puede conceder el turno a una pestaña antes de
 * mostrarle lo que otra acaba de escribir.
 */
export interface WriteFence {
  read(): Promise<string | undefined>;
  write(stamp: string): Promise<void>;
}

export type RecoveryNotice = "corrupt" | "incompatible_version" | null;

/** Lo que una pestaña sabe del almacenamiento tras su última lectura o escritura. */
export interface GuestStoreMemory {
  /** La preparación guardada con lo tecleado encima. */
  readonly state: GuestPracticeState;
  readonly raw: string | null | undefined;
  readonly recoveryNotice: RecoveryNotice;
  /** Hay cambios que no se pudieron escribir y solo viven en memoria. */
  readonly unsaved: boolean;
}

export interface AtomicTransitionOutcome extends GuestStoreMemory {
  readonly result: TransitionResult;
  readonly storageUnavailable: boolean;
}

export interface AtomicTransitionOptions {
  /** `null` fuerza el respaldo sin Web Locks. */
  readonly locks?: WebLocksLike | null;
  readonly fence?: WriteFence | null;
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
  const raw = storage === null ? undefined : readRaw(storage);
  return {
    state:
      storage === null ? loaded.state : applyTypedText(storage, loaded.state),
    raw,
    // Si no se puede ni leer, no hay datos que dar por corruptos.
    recoveryNotice:
      raw !== undefined &&
      (loaded.status === "corrupt" || loaded.status === "incompatible_version")
        ? loaded.status
        : null,
    unsaved: false,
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
    unsaved: memory.unsaved,
    storageUnavailable: true,
  };
}

/** Guarda al momento lo tecleado: no pide turno ni espera a otra pestaña. */
export function applyTypedAction(
  storage: StorageLike | null,
  memory: GuestStoreMemory,
  action: TypedAction,
): AtomicTransitionOutcome {
  if (storage === null) {
    return applyInMemory(memory, action, undefined);
  }
  const raw = readRaw(storage);
  const current =
    raw === undefined || raw === memory.raw
      ? memory
      : readGuestStoreMemory(storage);
  const result = transitionGuestState(current.state, action);
  if (!result.valid || result.state === current.state) {
    return { ...current, result, storageUnavailable: current.unsaved };
  }
  const written = writeTypedText(storage, action, result.state);
  const unsaved = current.unsaved || !written;
  return {
    ...current,
    result,
    state: result.state,
    unsaved,
    storageUnavailable: unsaved,
  };
}

function refused(
  memory: GuestStoreMemory,
  reason: InvalidTransitionReason,
): AtomicTransitionOutcome {
  return {
    ...memory,
    result: {
      state: memory.state,
      valid: false,
      reason,
      lastValidStep: memory.state.step,
    },
    storageUnavailable: memory.unsaved,
  };
}

/** Borrar no necesita escribir; solo dice que terminó si ya no queda nada. */
function removeGuestData(
  storage: StorageLike,
  action: GuestAction,
): AtomicTransitionOutcome {
  const keys = [GUEST_STORAGE_KEY, ...TYPED_TEXT_KEYS];
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // La comprobación siguiente dirá si quedó guardado.
    }
  }
  const gone = keys.every((key) => {
    try {
      return storage.getItem(key) === null;
    } catch {
      return false;
    }
  });
  if (!gone) {
    return refused(readGuestStoreMemory(storage), "clear_failed");
  }
  const result = transitionGuestState(readGuestStoreMemory(null).state, action);
  return {
    result,
    state: result.state,
    raw: null,
    recoveryNotice: null,
    unsaved: false,
    storageUnavailable: false,
  };
}

/** No contiene datos: solo permite reconocer si una lectura está al día. */
function stampOf(raw: string | null): string {
  if (raw === null) {
    return "empty";
  }
  let hash = 0x811c9dc5;
  for (let index = 0; index < raw.length; index += 1) {
    hash = Math.imul(hash ^ raw.charCodeAt(index), 0x01000193);
  }
  return `${raw.length}:${hash >>> 0}`;
}

let indexedDbFence: WriteFence | null = null;

/** Con el almacenamiento restringido, el propio acceso lanza SecurityError. */
function indexedDbFactory(): IDBFactory | null {
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

function browserFence(): WriteFence | null {
  const factory = indexedDbFactory();
  if (factory === null) {
    return null;
  }
  let database: Promise<IDBDatabase> | null = null;
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(FENCE_DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("fence");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  // Sin huella se sigue trabajando: un IndexedDB bloqueado no puede parar la app.
  const run = <T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | undefined> =>
    Promise.race([
      (async () => {
        database ??= open();
        const transaction = (await database).transaction("fence", mode);
        const request = operation(transaction.objectStore("fence"));
        return new Promise<T>((resolve, reject) => {
          transaction.oncomplete = () => resolve(request.result);
          transaction.onabort = () => reject(transaction.error);
        });
      })().catch(() => undefined),
      wait(FENCE_TIMEOUT_MS).then(() => undefined),
    ]);
  indexedDbFence ??= {
    read: async () => {
      const stamp: unknown = await run("readonly", (store) =>
        store.get("stamp"),
      );
      return typeof stamp === "string" ? stamp : undefined;
    },
    write: async (stamp) => {
      await run("readwrite", (store) => store.put(stamp, "stamp"));
    },
  };
  return indexedDbFence;
}

/** Espera, dentro del turno, a ver la última escritura de cualquier pestaña. */
async function catchUp(storage: StorageLike, fence: WriteFence): Promise<void> {
  const expected = await fence.read();
  if (expected === undefined) {
    return;
  }
  const deadline = Date.now() + FENCE_WAIT_MS;
  for (;;) {
    const raw = readRaw(storage);
    if (raw === undefined || stampOf(raw) === expected) {
      return;
    }
    if (Date.now() >= deadline) {
      // Alguien escribió sin dejar huella: se acepta lo visible y se rehace.
      await fence.write(stampOf(raw));
      return;
    }
    await wait(FENCE_POLL_MS);
  }
}

/** Devuelve null si otra pestaña escribió entre la lectura y el guardado. */
function readApplyWrite(
  storage: StorageLike,
  memory: GuestStoreMemory,
  action: GuestAction,
  options: AtomicTransitionOptions,
): AtomicTransitionOutcome | null {
  if (action.type === "CLEAR_ALL_DATA") {
    return removeGuestData(storage, action);
  }

  const raw = readRaw(storage);
  const current =
    raw === undefined || (memory.unsaved && raw === memory.raw)
      ? memory
      : readGuestStoreMemory(storage);
  const result = transitionGuestState(current.state, action, options.deps);

  if (!result.valid || result.state === current.state) {
    return { ...current, result, storageUnavailable: current.unsaved };
  }

  options.beforeWrite?.();
  if (readRaw(storage) !== raw) {
    return null;
  }

  const written = saveGuestState(storage, result.state);
  if (written) {
    pruneTypedText(storage, current.state, result.state);
  }
  return {
    result,
    state: result.state,
    raw: written ? readRaw(storage) : raw,
    recoveryNotice: written ? null : current.recoveryNotice,
    unsaved: !written,
    storageUnavailable: !written,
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
  critical: () => Promise<AtomicTransitionOutcome | null>,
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
        return await critical();
      }
      await wait(LEASE_SETTLE_MS);
      if (readLease(storage)?.ownerId === ownerId) {
        try {
          const outcome = await critical();
          if (outcome !== null) {
            return outcome;
          }
        } finally {
          try {
            storage.removeItem(GUEST_STORAGE_LEASE_KEY);
          } catch {
            // El turno caduca solo.
          }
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

/** Ejecuta el trabajo con el turno de escritura; null si no llegó a tenerlo. */
async function withTurn(
  storage: StorageLike,
  options: AtomicTransitionOptions,
  work: () => AtomicTransitionOutcome | null,
): Promise<AtomicTransitionOutcome | null> {
  const fence = options.fence !== undefined ? options.fence : browserFence();
  const critical = async () => {
    if (fence !== null) {
      await catchUp(storage, fence);
    }
    const before = readRaw(storage);
    const outcome = work();
    const after = readRaw(storage);
    if (fence !== null && after !== undefined && after !== before) {
      await fence.write(stampOf(after));
    }
    return outcome;
  };
  const locks = options.locks !== undefined ? options.locks : browserLocks();

  if (locks !== null) {
    let entered = false;
    try {
      return await locks.request(GUEST_STORAGE_LOCK_NAME, async () => {
        entered = true;
        return (await critical()) ?? (await critical());
      });
    } catch (error) {
      if (entered) {
        throw error;
      }
    }
  }

  const ownerId =
    options.ownerId ?? `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return withLease(storage, ownerId, critical);
}

/**
 * Lee, aplica la acción sobre lo último guardado y escribe sin que otra pestaña
 * pueda intercalarse. Lo tecleado se guarda antes de devolver la promesa.
 */
export async function executeAtomicGuestTransition(
  storage: StorageLike | null,
  memory: GuestStoreMemory,
  action: GuestAction,
  options: AtomicTransitionOptions = {},
): Promise<AtomicTransitionOutcome> {
  if (isTypedAction(action)) {
    return applyTypedAction(storage, memory, action);
  }
  if (storage === null) {
    return applyInMemory(memory, action, options.deps);
  }
  const outcome = await withTurn(storage, options, () =>
    readApplyWrite(storage, memory, action, options),
  );
  return outcome ?? refused(memory, "storage_busy");
}

/**
 * Sustituye la preparación completa, por ejemplo al recuperar un historial.
 * Con `expectedStateToken` solo reemplaza lo que la persona vio al confirmar.
 */
export async function replaceStoredGuestState(
  storage: StorageLike | null,
  next: GuestPracticeState,
  options: AtomicTransitionOptions & {
    readonly expectedStateToken?: string;
  } = {},
): Promise<AtomicTransitionOutcome> {
  const parsed = deserializeGuestState(serializeGuestState(next));
  const memory = readGuestStoreMemory(storage);
  if (parsed.status !== "ok") {
    return refused(memory, "invalid_state");
  }
  if (storage === null) {
    return refused(memory, "save_failed");
  }
  const outcome = await withTurn(storage, options, () => {
    const current = readGuestStoreMemory(storage);
    if (
      options.expectedStateToken !== undefined &&
      options.expectedStateToken !== getGuestStateReplaceToken(current.state)
    ) {
      return refused(current, "active_work_exists");
    }
    if (!saveGuestState(storage, parsed.state)) {
      return refused(current, "save_failed");
    }
    clearTypedText(storage);
    return {
      ...readGuestStoreMemory(storage),
      result: {
        state: parsed.state,
        valid: true,
        lastValidStep: parsed.state.step,
      },
      storageUnavailable: false,
    };
  });
  return outcome ?? refused(memory, "storage_busy");
}
