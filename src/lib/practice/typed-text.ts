import {
  MAX_CV_PAGES,
  MAX_CV_TEXT_LENGTH,
  MAX_GUIDED_ANSWER_LENGTH,
} from "../cv/limits.ts";
import { normalizeVacancyText } from "../cv/validation.ts";
import { transitionGuestState } from "./machine.ts";
import { GUEST_STORAGE_KEY, type StorageLike } from "./storage.ts";
import { isSupportLevelId } from "./support.ts";
import type { GuestAction, GuestPracticeState } from "./types.ts";

/**
 * Lo que la persona teclea o abre se guarda al momento, sin esperar turno, cada
 * campo en su propia clave. Así sobrevive a una recarga y no puede pisar la
 * preparación que otra pestaña esté guardando.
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

export const TYPED_TEXT_KEYS: readonly string[] = [
  "draft",
  "support",
  "vacancy",
  "guided.0",
  "guided.1",
  "guided.2",
  ...Array.from({ length: MAX_CV_PAGES }, (_, index) => `cv.${index + 1}`),
].map((name) => TYPED_KEY_PREFIX + name);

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

function keyOf(action: TypedAction): string {
  switch (action.type) {
    case "UPDATE_DRAFT":
      return `${TYPED_KEY_PREFIX}draft`;
    case "CHANGE_SUPPORT":
      return `${TYPED_KEY_PREFIX}support`;
    case "UPDATE_VACANCY":
      return `${TYPED_KEY_PREFIX}vacancy`;
    case "UPDATE_GUIDED_ANSWER":
      return `${TYPED_KEY_PREFIX}guided.${action.index}`;
    case "UPDATE_CV_PAGE_TEXT":
      return `${TYPED_KEY_PREFIX}cv.${action.pageNumber}`;
  }
}

/** Devuelve las acciones que reproducen una entrada; ninguna si no se entiende. */
function readEntry(storage: StorageLike, key: string): readonly TypedAction[] {
  try {
    const entry = JSON.parse(storage.getItem(key) ?? "null") as Record<
      string,
      unknown
    > | null;
    if (entry === null) {
      return [];
    }
    const turnId =
      typeof entry.turnId === "string" ? entry.turnId : undefined;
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
  } catch {
    return [];
  }
}

function replay(
  state: GuestPracticeState,
  actions: readonly TypedAction[],
): GuestPracticeState {
  return actions.reduce((current, action) => {
    const result = transitionGuestState(current, action);
    return result.valid ? result.state : current;
  }, state);
}

/** La preparación guardada más lo tecleado desde entonces. */
export function applyTypedText(
  storage: StorageLike,
  state: GuestPracticeState,
): GuestPracticeState {
  return TYPED_TEXT_KEYS.reduce(
    (current, key) => replay(current, readEntry(storage, key)),
    state,
  );
}

export function writeTypedText(
  storage: StorageLike,
  action: TypedAction,
  next: GuestPracticeState,
): boolean {
  const key = keyOf(action);
  const entry =
    action.type === "CHANGE_SUPPORT" && "maxSupportSeen" in next.step
      ? { ...action, seen: next.step.maxSupportSeen }
      : action;
  try {
    storage.setItem(key, JSON.stringify(entry));
    return true;
  } catch {
    // Una copia vieja taparía lo que ahora solo está en memoria.
    removeKey(storage, key);
    return false;
  }
}

function removeKey(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Sin permiso para borrar tampoco lo hay para leer después.
  }
}

function activeTurn(state: GuestPracticeState): string | undefined {
  return "turnId" in state.step ? state.step.turnId : undefined;
}

/** Lo tecleado ya no describe la preparación recién guardada. */
function isObsolete(action: TypedAction, after: GuestPracticeState): boolean {
  switch (action.type) {
    case "UPDATE_DRAFT":
    case "CHANGE_SUPPORT":
      return action.turnId !== activeTurn(after);
    case "UPDATE_VACANCY":
      return after.vacancyText !== normalizeVacancyText(action.vacancyText);
    case "UPDATE_GUIDED_ANSWER":
      return (
        after.guidedAnswers[action.index] !==
        action.text.slice(0, MAX_GUIDED_ANSWER_LENGTH)
      );
    case "UPDATE_CV_PAGE_TEXT":
      return (
        after.cvPages.find((page) => page.pageNumber === action.pageNumber)
          ?.text !== action.text.slice(0, MAX_CV_TEXT_LENGTH)
      );
  }
}

/** Retira solo lo que el cambio recién guardado deja sin sentido. */
export function pruneTypedText(
  storage: StorageLike,
  before: GuestPracticeState,
  after: GuestPracticeState,
): void {
  // Un turno nuevo empieza en blanco aunque repita el identificador de otro.
  const newTurn = activeTurn(before) !== activeTurn(after);
  for (const key of TYPED_TEXT_KEYS) {
    // Lo que esta pestaña no ve no se toca: otra puede haberlo escrito ahora.
    if (storage.getItem(key) === null) {
      continue;
    }
    const action = readEntry(storage, key).at(-1);
    if (
      action === undefined ||
      (newTurn &&
        (action.type === "UPDATE_DRAFT" || action.type === "CHANGE_SUPPORT")) ||
      isObsolete(action, after)
    ) {
      removeKey(storage, key);
    }
  }
}

export function clearTypedText(storage: StorageLike): void {
  for (const key of TYPED_TEXT_KEYS) {
    removeKey(storage, key);
  }
}
