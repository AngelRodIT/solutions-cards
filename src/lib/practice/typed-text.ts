import { freshId, transitionGuestState } from "./machine.ts";
import { GUEST_STORAGE_KEY, type StorageLike } from "./storage.ts";
import { isSupportLevelId } from "./support.ts";
import type { GuestAction, GuestPracticeState } from "./types.ts";

/**
 * Lo que la persona teclea o abre se guarda al momento, sin esperar turno.
 * Cada escritura estrena clave: quien retira una clave retira exactamente lo que
 * leyó, y lo que otra pestaña teclee entretanto queda en otra.
 */
export type TypedAction = Extract<
  GuestAction,
  {
    readonly type:
      | "UPDATE_DRAFT"
      | "CHANGE_SUPPORT"
      | "UPDATE_CV_PAGE_TEXT"
      | "UPDATE_GUIDED_ANSWER"
      | "UPDATE_VACANCY";
  }
>;

const TYPED_KEY_PREFIX = `${GUEST_STORAGE_KEY}.typed.`;
// campo#momento-azar
const TYPED_KEY_RE = /^([a-z]+(?:\.\d+)?)#(\d+)-/;

export function isTypedTextKey(key: string): boolean {
  return key.startsWith(TYPED_KEY_PREFIX);
}

export function isTypedAction(action: GuestAction): action is TypedAction {
  return (
    action.type === "UPDATE_DRAFT" ||
    action.type === "CHANGE_SUPPORT" ||
    action.type === "UPDATE_CV_PAGE_TEXT" ||
    action.type === "UPDATE_GUIDED_ANSWER" ||
    action.type === "UPDATE_VACANCY"
  );
}

function fieldOf(action: TypedAction): string {
  switch (action.type) {
    case "UPDATE_DRAFT":
      return "draft";
    case "CHANGE_SUPPORT":
      return "support";
    case "UPDATE_VACANCY":
      return "vacancy";
    case "UPDATE_GUIDED_ANSWER":
      return `guided.${action.index}`;
    case "UPDATE_CV_PAGE_TEXT":
      return `cv.${action.pageNumber}`;
  }
}

/**
 * Qué versión del campo se estaba editando: si una preparación nueva lo
 * reemplaza, lo tecleado sobre la anterior ya no se aplica. El borrador y el
 * apoyo se atan a su turno, que no se repite.
 */
function scopeOf(
  action: TypedAction,
  state: GuestPracticeState,
): string | undefined {
  switch (action.type) {
    case "UPDATE_DRAFT":
    case "CHANGE_SUPPORT":
      return undefined;
    case "UPDATE_VACANCY":
      return state.scopes?.vacancy;
    case "UPDATE_GUIDED_ANSWER":
      return state.scopes?.guided;
    case "UPDATE_CV_PAGE_TEXT":
      return state.scopes?.cv;
  }
}

interface TypedKey {
  readonly key: string;
  readonly field: string;
  readonly at: number;
}

function parseKey(key: string): TypedKey | null {
  const match = TYPED_KEY_RE.exec(key.slice(TYPED_KEY_PREFIX.length));
  return match === null
    ? null
    : { key, field: match[1]!, at: Number(match[2]) };
}

function listTypedKeys(storage: StorageLike): readonly TypedKey[] {
  const found: TypedKey[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      const parsed =
        key !== null && isTypedTextKey(key) ? parseKey(key) : null;
      if (parsed !== null) {
        found.push(parsed);
      }
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

/** Las acciones que reproducen una entrada; ninguna si no se entiende. */
function toActions(
  entry: Record<string, unknown>,
): readonly TypedAction[] {
  const turnId = typeof entry.turnId === "string" ? entry.turnId : undefined;
  switch (entry.type) {
    case "UPDATE_DRAFT":
      return typeof entry.draft === "string"
        ? [{ type: entry.type, draft: entry.draft, turnId }]
        : [];
    case "CHANGE_SUPPORT":
      // Primero la mayor ayuda vista, después la que quedó abierta.
      return isSupportLevelId(entry.level) && isSupportLevelId(entry.seen)
        ? [
            { type: entry.type, level: entry.seen, turnId },
            { type: entry.type, level: entry.level, turnId },
          ]
        : [];
    case "UPDATE_VACANCY":
      return typeof entry.vacancyText === "string"
        ? [{ type: entry.type, vacancyText: entry.vacancyText }]
        : [];
    case "UPDATE_GUIDED_ANSWER":
      return (entry.index === 0 || entry.index === 1 || entry.index === 2) &&
        typeof entry.text === "string"
        ? [{ type: entry.type, index: entry.index, text: entry.text }]
        : [];
    case "UPDATE_CV_PAGE_TEXT":
      return typeof entry.pageNumber === "number" &&
        typeof entry.text === "string"
        ? [
            {
              type: entry.type,
              pageNumber: entry.pageNumber,
              text: entry.text,
            },
          ]
        : [];
    default:
      return [];
  }
}

export interface TypedOverlay {
  readonly state: GuestPracticeState;
  /** Las claves exactas cuyo contenido ya está en `state`. */
  readonly keys: readonly string[];
}

function applyEntry(
  storage: StorageLike,
  key: string,
  state: GuestPracticeState,
): GuestPracticeState | null {
  try {
    const entry = JSON.parse(storage.getItem(key) ?? "null") as Record<
      string,
      unknown
    > | null;
    if (entry === null) {
      return null;
    }
    let next: GuestPracticeState | null = null;
    for (const action of toActions(entry)) {
      if (entry.scope !== scopeOf(action, state)) {
        return null;
      }
      const result = transitionGuestState(next ?? state, action);
      if (result.valid) {
        next = result.state;
      }
    }
    return next;
  } catch {
    return null;
  }
}

/** La preparación guardada más lo tecleado desde entonces. */
export function applyTypedText(
  storage: StorageLike,
  state: GuestPracticeState,
): TypedOverlay {
  let current = state;
  const keys: string[] = [];
  for (const { key } of listTypedKeys(storage)) {
    const next = applyEntry(storage, key, current);
    if (next !== null) {
      current = next;
      keys.push(key);
    }
  }
  return { state: current, keys };
}

export function removeTypedText(
  storage: StorageLike,
  keys: readonly string[],
): void {
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // Sin permiso para borrar tampoco lo hay para leer después.
    }
  }
}

/**
 * Guarda lo tecleado y retira las entradas anteriores del mismo campo que ya
 * estaban incorporadas. Devuelve las claves incorporadas tras escribir.
 */
export function writeTypedText(
  storage: StorageLike,
  action: TypedAction,
  next: GuestPracticeState,
  incorporated: readonly string[],
): { readonly written: boolean; readonly keys: readonly string[] } {
  const field = fieldOf(action);
  const previous = incorporated.filter((key) => parseKey(key)?.field === field);
  const others = incorporated.filter((key) => !previous.includes(key));
  // Se aplica encima de todo lo visible del campo, aunque sea del mismo instante.
  const at = Math.max(
    Date.now(),
    ...listTypedKeys(storage)
      .filter((item) => item.field === field)
      .map((item) => item.at + 1),
  );
  const key = `${TYPED_KEY_PREFIX}${field}#${at}-${freshId()}`;
  const entry = JSON.stringify({
    ...action,
    scope: scopeOf(action, next),
    seen:
      action.type === "CHANGE_SUPPORT" && "maxSupportSeen" in next.step
        ? next.step.maxSupportSeen
        : undefined,
  });
  const store = () => {
    try {
      storage.setItem(key, entry);
      return true;
    } catch {
      return false;
    }
  };

  // Sin cuota, liberar la copia anterior puede bastar; y si no basta, una copia
  // vieja taparía lo que ahora solo está en memoria.
  const written = store() || (removeTypedText(storage, previous), store());
  removeTypedText(storage, previous);
  return { written, keys: written ? [...others, key] : others };
}
