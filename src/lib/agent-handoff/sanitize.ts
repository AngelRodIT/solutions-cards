import {
  isContactInfoLine,
  stripContactFragments,
} from "../cv/contact-filter.ts";
import type { GuestPracticeState } from "../practice/types.ts";
import { foldAccents } from "./text.ts";

export const NAME_PLACEHOLDER = "[nombre omitido]";
export const CONTACT_PLACEHOLDER = "[dato de contacto omitido]";

const NAME_PARTICLES = new Set([
  "de", "del", "la", "las", "los", "y", "da", "das", "do", "dos", "van", "von",
]);

// Palabras de puesto, tecnología o sección que nunca se tratan como nombre.
const NOT_NAME_WORDS = new Set(
  (
    "desarrollador desarrolladora developer engineer ingeniero ingeniera senior junior semi ssr lead " +
    "lider tech technology software backend frontend front back end full stack fullstack web mobile movil " +
    "cloud devops data datos analyst analista architect arquitecto arquitecta tester manager gerente " +
    "consultor consultora consultant programador programadora sistemas systems informatica computer " +
    "science curriculum vitae resume hoja vida perfil profile experiencia experience proyectos projects " +
    "habilidades skills educacion education formacion contacto contact resumen summary sobre about " +
    "profesional professional java javascript typescript python ruby react node angular sql aws azure " +
    "google docker kubernetes linux scrum master product owner team equipo remoto remote hibrido final " +
    "actualizado nuevo copia version ingles english espanol spanish ciudad city cv el en para con por " +
    "un una the of and in for with my mi technical tecnico tecnica support soporte security seguridad " +
    "network redes database administrador administradora administrator designer disenador disenadora " +
    "especialista infraestructura infrastructure platform plataforma solutions soluciones site " +
    "reliability machine learning desarrollo development aplicaciones applications coordinador jefe " +
    "jefa director directora practicante becario intern trainee objetivo trayectoria laboral " +
    "informacion personal personales datos historial trabajo work history career objective"
  ).split(" "),
);

const WORD_RE = /\p{L}[\p{L}\p{M}'’]*/gu;

function words(value: string): string[] {
  return value.match(WORD_RE) ?? [];
}

function looksLikeName(segment: string): string[] {
  if (/[\d@/\\:_#+()[\]<>]|\.\p{L}/u.test(segment)) {
    return [];
  }
  const parts = words(segment);
  const significant = parts.filter(
    (part) => !NAME_PARTICLES.has(foldAccents(part)),
  );
  if (significant.length < 2 || significant.length > 5) {
    return [];
  }
  const valid = significant.every(
    (part) =>
      /^\p{Lu}/u.test(part) && !NOT_NAME_WORDS.has(foldAccents(part)),
  );
  return valid ? significant : [];
}

const LABELLED_NAME_RE =
  /(?:\b(?:[Mm]e llamo|[Mm]i nombre es|[Mm]y name is|[Nn]ombre(?: completo)?\s*:|[Nn]ame\s*:)|\b[Ss]oy)\s+((?:\p{Lu}[\p{L}\p{M}'’-]*)(?:\s+(?:(?:de|del|la|y)\s+)*\p{Lu}[\p{L}\p{M}'’-]*){0,4})/gu;

function labelledNames(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(LABELLED_NAME_RE)) {
    const parts = words(match[1] ?? "").filter(
      (part) => !NAME_PARTICLES.has(foldAccents(part)),
    );
    const names: string[] = [];
    for (const part of parts) {
      if (NOT_NAME_WORDS.has(foldAccents(part))) {
        break;
      }
      names.push(part);
    }
    // «Soy X» con una sola palabra suele ser un puesto, no un nombre.
    if (names.length >= (/^soy\b/i.test(match[0]) ? 2 : 1)) {
      found.push(...names);
    }
  }
  return found;
}

function headerName(state: GuestPracticeState): string[] {
  const lines = (state.cvPages[0]?.text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 5);
  for (const line of lines) {
    for (const segment of line.split(/\s*[|·•,]\s*|\s+[-–—]\s+/)) {
      const name = looksLikeName(segment);
      if (name.length > 0) {
        return name;
      }
    }
  }
  return [];
}

function fileNameName(fileName: string): string[] {
  const parts = words(
    fileName.replace(/\.pdf$/i, "").replace(/[_\-.]+/g, " "),
  );
  const found: string[] = [];
  let run: string[] = [];
  for (const part of [...parts, ""]) {
    if (/^\p{Lu}/u.test(part) && !NOT_NAME_WORDS.has(foldAccents(part))) {
      run.push(part);
      continue;
    }
    if (run.length >= 2) {
      found.push(...run);
    }
    run = [];
  }
  return found;
}

/** Palabras (sin tildes, en minúsculas) que forman el nombre de la persona. */
export function detectNameTokens(
  state: GuestPracticeState,
): ReadonlySet<string> {
  const free = [
    state.vacancyText,
    ...state.cvPages.map((page) => page.text),
    ...state.guidedAnswers,
    ...state.facts.map((fact) => fact.text),
  ];
  const candidates = [
    ...words(state.personName),
    ...headerName(state),
    ...fileNameName(state.cvFileName),
    ...free.flatMap(labelledNames),
  ];
  const tokens = new Set<string>();
  for (const candidate of candidates) {
    const folded = foldAccents(candidate);
    if (folded.length >= 2 && !NAME_PARTICLES.has(folded)) {
      tokens.add(folded);
    }
  }
  return tokens;
}

function redactNames(text: string, tokens: ReadonlySet<string>): string {
  if (tokens.size === 0) {
    return text;
  }
  const isNameWord = (word: string) =>
    word.split("-").some((part) => tokens.has(foldAccents(part)));
  const matches = [...text.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)];
  const ranges: [number, number][] = [];
  let run: RegExpExecArray[] = [];

  const flush = () => {
    const first = run[0];
    const last = run.at(-1);
    // Una palabra suelta en minúscula puede ser vocabulario («campos», «cruz»).
    if (
      first !== undefined &&
      last !== undefined &&
      (run.length > 1 || (first[0].length >= 3 && /^\p{Lu}/u.test(first[0])))
    ) {
      ranges.push([first.index, last.index + last[0].length]);
    }
    run = [];
  };

  for (const match of matches) {
    const previous = run.at(-1);
    if (previous !== undefined) {
      const gap = text.slice(previous.index + previous[0].length, match.index);
      if (!/^\s+(?:(?:de|del|la|y)\s+)*$/iu.test(gap)) {
        flush();
      }
    }
    if (isNameWord(match[0])) {
      run.push(match);
    } else if (!NAME_PARTICLES.has(foldAccents(match[0]))) {
      flush();
    }
  }
  flush();

  let result = text;
  for (const [start, end] of ranges.reverse()) {
    result = result.slice(0, start) + NAME_PLACEHOLDER + result.slice(end);
  }
  return result;
}

const INLINE_EMAIL_RE =
  /[^\s<>()[\]{},;:|]+@[^\s<>()[\]{},;|@/]+\.\p{L}{2,}/gu;
const INLINE_URL_RE =
  /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|dev|io|me|es|mx|co|ar|cl|pe)\/[^\s<>()]+/giu;
const INLINE_DOMAIN_RE =
  /\b(?:[\p{L}0-9-]+\.)+(?:com|net|org|dev|io|me|es|mx|co|ar|cl|pe)\b/giu;
const INLINE_HANDLE_RE = /(?<![\p{L}\p{N}_/])@[\p{L}\p{N}_.-]{2,}/gu;
const INLINE_PHONE_RE =
  /(?<![\p{L}\p{N}.,])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d(?:[\s.-]?\d){6,13}(?![\p{L}\p{N}]|[.,]\d)/gu;

function isPhoneLike(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return false;
  }
  if (candidate.startsWith("+")) {
    return true;
  }
  return !(
    /^(?:19|20)\d{2}(?:\s*-\s*|\s)(?:19|20)\d{2}$/.test(candidate) ||
    /^(?:19|20)\d{2}[-.]\d{2}[-.]\d{2}$/.test(candidate) ||
    /^\d{1,3}(?:\.\d{1,3}){2,}$/.test(candidate) ||
    /^\d{1,3}(?: \d{3})* 000$/.test(candidate) ||
    /000000$/.test(candidate)
  );
}

function redactContacts(text: string, tokens: ReadonlySet<string>): string {
  const mentionsName = (value: string) => {
    const folded = foldAccents(value);
    return [...tokens].some(
      (token) => token.length >= 3 && folded.includes(token),
    );
  };
  return text
    .replace(INLINE_EMAIL_RE, CONTACT_PLACEHOLDER)
    .replace(INLINE_URL_RE, CONTACT_PLACEHOLDER)
    .replace(INLINE_DOMAIN_RE, (match) =>
      mentionsName(match) ? CONTACT_PLACEHOLDER : match,
    )
    .replace(INLINE_HANDLE_RE, (match) =>
      mentionsName(match) ? CONTACT_PLACEHOLDER : match,
    )
    .replace(INLINE_PHONE_RE, (match) =>
      isPhoneLike(match) ? CONTACT_PLACEHOLDER : match,
    );
}

export interface SanitizedText {
  readonly text: string;
  readonly changed: boolean;
}

/** Quita nombre y datos de contacto antes de que un texto salga de la app. */
export function sanitizeForAgent(
  value: string,
  nameTokens: ReadonlySet<string>,
): SanitizedText {
  const original = value.replace(/\s+/g, " ").trim();
  let text = redactNames(redactContacts(original, nameTokens), nameTokens);
  if (isContactInfoLine(text)) {
    text = stripContactFragments(text).keptText;
  }
  // Un texto que quedó solo en marcadores no aporta nada.
  const remainder = text
    .replaceAll(NAME_PLACEHOLDER, "")
    .replaceAll(CONTACT_PLACEHOLDER, "");
  if (!/[\p{L}\p{N}]/u.test(remainder)) {
    text = "";
  }
  return { text, changed: text !== original };
}
