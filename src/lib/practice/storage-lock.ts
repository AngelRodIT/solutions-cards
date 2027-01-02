import { MAX_SAVED_AGENT_FAULTS } from "../agent-handoff/limits.ts";
import {
  GUEST_STORAGE_KEY,
  deserializeGuestState,
  listAppKeys,
  loadGuestState,
  saveGuestState,
  serializeGuestState,
  type StorageLike,
} from "./storage.ts";
import {
  freshScopes,
  getGuestStateReplaceToken,
  transitionGuestState,
  type TransitionDeps,
} from "./machine.ts";
import {
  applyTypedText,
  bindToContent,
  ensureGeneration,
  isTypedAction,
  readGeneration,
  removeTypedText,
  writeTypedText,
  type TypedAction,
} from "./typed-text.ts";
import type {
  GuestAction,
  GuestPracticeState,
  InvalidTransitionReason,
  SavedAgentFault,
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
  /** Claves tecleadas que ya están en `state`: las únicas que puede retirar. */
  readonly typedKeys: readonly string[];
  /** Marca del almacén al leer; si cambia, lo leído se borró. */
  readonly generation: string | null;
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
  const typed =
    storage === null
      ? { state: loaded.state, keys: [] }
      : applyTypedText(storage, loaded.state);
  return {
    state: typed.state,
    typedKeys: typed.keys,
    generation: storage === null ? null : readGeneration(storage),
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

/**
 * Primera lectura de una pestaña. Si hay datos guardados antes de que existiera
 * la marca de borrado, la estrena. Solo al abrir: releer nunca escribe.
 */
export function openGuestStore(
  storage: StorageLike | null,
): GuestStoreMemory {
  if (storage !== null && typeof readRaw(storage) === "string") {
    ensureGeneration(storage);
  }
  return readGuestStoreMemory(storage);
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
    typedKeys: memory.typedKeys,
    generation: memory.generation,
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
  // Otra pestaña borró lo que esta tenía delante: no se vuelve a escribir.
  const erased =
    (memory.generation !== null &&
      readGeneration(storage) !== memory.generation) ||
    (typeof memory.raw === "string" && raw === null);
  if (erased) {
    return refused(readGuestStoreMemory(storage), "content_replaced");
  }
  const bound = bindToContent(action, memory.state);
  const result = transitionGuestState(current.state, bound);
  if (!result.valid || result.state === current.state) {
    return { ...current, result, storageUnavailable: current.unsaved };
  }
  const generation = ensureGeneration(storage);
  const { written, keys } = writeTypedText(
    storage,
    bound,
    result.state,
    current.typedKeys,
    generation,
  );
  const unsaved = current.unsaved || !written;
  return {
    ...current,
    result,
    state: result.state,
    typedKeys: keys,
    generation,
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

/** Enumera lo que haya en lugar de fiarse de una lista de claves conocidas. */
function removeAppKeys(storage: StorageLike): boolean {
  // Otra pestaña puede estar escribiendo mientras se borra: se repasa.
  for (let pass = 0; pass < 3; pass += 1) {
    try {
      // El turno de escritura no guarda datos y otra pestaña puede pedirlo ya.
      // La preparación primero: quien vea faltar lo demás ya no la ve.
      const keys = [...listAppKeys(storage)].sort(
        (a) => (a === GUEST_STORAGE_KEY ? -1 : 1),
      );
      if (
        pass > 0 &&
        keys.every((key) => key === GUEST_STORAGE_LEASE_KEY)
      ) {
        return true;
      }
      for (const key of keys) {
        storage.removeItem(key);
      }
    } catch {
      return false;
    }
  }
  return false;
}

/** Borrar no necesita escribir; solo dice que terminó si ya no queda nada. */
function removeGuestData(
  storage: StorageLike,
  action: GuestAction,
): AtomicTransitionOutcome {
  if (!removeAppKeys(storage)) {
    return refused(readGuestStoreMemory(storage), "clear_failed");
  }
  const result = transitionGuestState(readGuestStoreMemory(null).state, action);
  return {
    result,
    state: result.state,
    raw: null,
    recoveryNotice: null,
    unsaved: false,
    typedKeys: [],
    generation: null,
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
    // Ya van dentro de lo guardado; lo tecleado después tiene otra clave.
    removeTypedText(storage, current.typedKeys);
  }
  return {
    typedKeys: written ? [] : current.typedKeys,
    generation: written ? ensureGeneration(storage) : current.generation,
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

function mergePreservedAgentFaults(
  existing: readonly SavedAgentFault[] | undefined,
  incoming: readonly SavedAgentFault[] | undefined,
): readonly SavedAgentFault[] {
  const base = existing ?? [];
  const extra = incoming ?? [];
  if (extra.length === 0) {
    return base;
  }
  const seen = new Set(base.map((fault) => fault.id));
  const merged = [...base];
  for (const fault of extra) {
    if (!seen.has(fault.id) && merged.length < MAX_SAVED_AGENT_FAULTS) {
      seen.add(fault.id);
      merged.push(fault);
    }
  }
  return merged;
}

/**
 * Sustituye la preparación completa, por ejemplo al recuperar un historial.
 * Con `expectedStateToken` solo reemplaza lo que la persona vio al confirmar.
 * Los fallos guardados del agente en este navegador se conservan siempre.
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
    options.beforeWrite?.();
    const replacement = {
      ...parsed.state,
      agentFaults: mergePreservedAgentFaults(
        current.state.agentFaults,
        parsed.state.agentFaults,
      ),
      scopes: freshScopes(parsed.state, ["vacancy", "guided", "cv"]),
    };
    if (!saveGuestState(storage, replacement)) {
      return refused(current, "save_failed");
    }
    removeTypedText(storage, current.typedKeys);
    return {
      ...readGuestStoreMemory(storage),
      result: {
        state: replacement,
        valid: true,
        lastValidStep: replacement.step,
      },
      storageUnavailable: false,
    };
  });
  return outcome ?? refused(memory, "storage_busy");
}
