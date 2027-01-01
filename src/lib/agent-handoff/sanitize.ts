import {
  hasPhoneContactContext,
  isContactInfoLine,
  isDateOrYearSpan,
  stripContactFragments,
} from "../cv/contact-filter.ts";
import type { GuestPracticeState } from "../practice/types.ts";
import { foldAccents } from "./text.ts";

export const NAME_PLACEHOLDER = "[nombre omitido]";
export const CONTACT_PLACEHOLDER = "[dato de contacto omitido]";

const NAME_PARTICLES = new Set([
  "de", "del", "la", "las", "los", "y", "da", "das", "do", "dos", "van", "von", "der", "den", "di", "du",
]);

// Un puesto junto a un nombre delata una cabecera («Desarrolladora | Ana López»).
const ROLE_WORDS = new Set(
  (
    "desarrollador desarrolladora developer engineer ingeniero ingeniera lider lead analyst analista " +
    "architect arquitecto arquitecta tester manager gerente consultor consultora consultant " +
    "programador programadora administrador administradora administrator designer disenador " +
    "disenadora especialista practicante becario intern trainee director directora jefe jefa " +
    "coordinador estudiante master owner researcher scientist specialist founder cofounder " +
    "fundador fundadora"
  ).split(" "),
);

// Palabras de puesto, tecnología o sección que nunca se tratan como nombre.
const NOT_NAME_WORDS = new Set([
  ...ROLE_WORDS,
  ...(
    "senior junior semi ssr tech technology software backend frontend front back end full stack " +
    "fullstack web mobile movil cloud devops data datos sistemas systems informatica computer " +
    "science curriculum vitae resume hoja vida perfil profile experiencia experience proyectos " +
    "projects habilidades skills educacion education formacion contacto contact resumen summary " +
    "sobre about profesional professional java javascript typescript python ruby react node angular " +
    "sql aws azure google docker kubernetes linux spring boot visual studio power github actions " +
    "native scrum product team equipo remoto remote hibrido final actualizado nuevo copia version " +
    "ingles english espanol spanish ciudad city cv el en para con por un una the of and in for with " +
    "my mi technical tecnico tecnica support soporte security seguridad network redes database " +
    "infraestructura infrastructure platform plataforma solutions soluciones site reliability " +
    "machine learning desarrollo development aplicaciones applications objetivo trayectoria " +
    "laboral informacion personal personales historial trabajo work history career objective " +
    "freelance licenciado licenciada autodidacta soy hola yo automation business intelligence " +
    "release marketing community qa ux ui sre dba bi it ti cto ceo pm po"
  ).split(" "),
]);

const WORD_RE = /\p{L}[\p{L}\p{M}'’]*/gu;

function words(value: string): string[] {
  return value.match(WORD_RE) ?? [];
}

/**
 * Una palabra de la lista de partículas solo enlaza si la sigue otra con forma de nombre.
 * Con mayúscula y cerrando el nombre es un apellido («Wei Du», «Thanh Van»).
 */
function isLinkingParticle(parts: readonly string[], index: number): boolean {
  const part = parts[index]!;
  if (!NAME_PARTICLES.has(foldAccents(part))) {
    return false;
  }
  if (!/^\p{Lu}/u.test(part)) {
    return true;
  }
  const next = parts
    .slice(index + 1)
    .find((word) => !NAME_PARTICLES.has(foldAccents(word)));
  return (
    next !== undefined &&
    /^\p{Lu}/u.test(next) &&
    !NOT_NAME_WORDS.has(foldAccents(next)) &&
    !COMMON_ACRONYMS.has(foldAccents(next))
  );
}

function withoutLinkingParticles(parts: readonly string[]): string[] {
  return parts.filter((_, index) => !isLinkingParticle(parts, index));
}

function looksLikeName(segment: string): string[] {
  if (/[\d@/\\:_#+()[\]<>]|\.\p{L}/u.test(segment)) {
    return [];
  }
  const significant = withoutLinkingParticles(words(segment));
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
  /(?:\b(?:[Mm]e llamo|[Mm]i nombre es|[Mm]y name is|[Nn]ombre(?: completo)?\s*:|[Nn]ame\s*:)|\b(?:[Ss]oy|SOY))\s+((?:\p{Lu}\.|\p{Lu}[\p{L}\p{M}'’-]*)(?:\s+(?:(?:de|del|la|las|los|y|da|das|do|dos|van|von|der|den|di|du)\s+)*(?:\p{Lu}\.|\p{Lu}[\p{L}\p{M}'’-]*)){0,7})/gu;

function isRoleOrTech(part: string): boolean {
  return NOT_NAME_WORDS.has(foldAccents(part));
}

// Siglas que tras una partícula nombran un área («de SAP»), además de las ya listadas.
const COMMON_ACRONYMS = new Set(
  "sap erp crm rrhh rh api apis ml ia ai seo gcp ci cd iot etl html css php tic ibm".split(" "),
);

/** Las palabras con forma de nombre, hasta la primera que no lo sea. */
function leadingName(phrase: string): string[] {
  const names: string[] = [];
  let bridged = false;
  const parts = words(phrase);
  for (const [index, part] of parts.entries()) {
    if (isLinkingParticle(parts, index)) {
      bridged = true;
      continue;
    }
    // Tras una partícula, unas mayúsculas siguen el nombre («del RÍO») salvo sigla conocida.
    if (isRoleOrTech(part) || (bridged && COMMON_ACRONYMS.has(foldAccents(part)))) {
      break;
    }
    names.push(part);
    bridged = false;
  }
  return names;
}

function labelledNames(text: string): string[] {
  return [...text.matchAll(LABELLED_NAME_RE)].flatMap((match) => {
    const names = leadingName(match[1] ?? "");
    // Tras «Soy», unas mayúsculas sueltas son siglas, no un nombre.
    const acronym =
      /^soy\b/i.test(match[0]) &&
      names.length === 1 &&
      !/\p{Ll}/u.test(names[0]!);
    return acronym ? [] : names;
  });
}

const HEADER_SEPARATOR_RE = /\s*[|·•]\s*/;
// La coma y el guion también aparecen en prosa: exigen un puesto justo al lado.
const LIST_SEPARATOR_RE = /\s*,\s*|\s+[-–—]\s+/;

/** «Desarrolladora web» o «Marketing Manager», no «Trabajé como analista». */
function isJobTitle(segment: string | undefined): boolean {
  const parts = words(segment ?? "").filter(
    (part) => !NAME_PARTICLES.has(foldAccents(part)),
  );
  const first = parts[0];
  return (
    first !== undefined &&
    parts.some((part) => ROLE_WORDS.has(foldAccents(part))) &&
    (isRoleOrTech(first) ||
      !/\p{Ll}/u.test(first) ||
      parts.every((part) => /^\p{Lu}/u.test(part)))
  );
}

function separatedNames(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const segments = line.split(HEADER_SEPARATOR_RE);
    const hasRole = segments.some((segment) =>
      words(segment).some((part) => ROLE_WORDS.has(foldAccents(part))),
    );
    const besideRole = segments.flatMap((segment) => {
      const items = segment.split(LIST_SEPARATOR_RE);
      return items.flatMap((item, i) =>
        isJobTitle(items[i - 1]) || isJobTitle(items[i + 1])
          ? looksLikeName(item)
          : [],
      );
    });
    return [...(hasRole ? segments.flatMap(looksLikeName) : []), ...besideRole];
  });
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
    ...withoutLinkingParticles(words(state.personName)),
    ...headerName(state),
    ...withoutLinkingParticles(fileNameName(state.cvFileName)),
    ...free.flatMap(labelledNames),
    ...[
      state.vacancyText,
      ...state.guidedAnswers,
      ...state.facts.map((fact) => fact.text),
    ].flatMap(separatedNames),
  ];
  const tokens = new Set<string>();
  for (const candidate of candidates) {
    const folded = foldAccents(candidate);
    if (folded.length >= 2) {
      tokens.add(folded);
    }
  }
  return tokens;
}

// Entre dos palabras de un nombre solo caben espacios y partículas.
const NAME_GAP_RE = new RegExp(
  `^\\s+(?:(?:${[...NAME_PARTICLES].join("|")})\\s+)*$`,
  "iu",
);

function redactNames(text: string, tokens: ReadonlySet<string>): string {
  if (tokens.size === 0) {
    return text;
  }
  // Un apellido igual a una partícula solo cuenta con mayúscula: «de» no se toca.
  const isNameWord = (word: string) =>
    word.split("-").some((part) => {
      const folded = foldAccents(part);
      return (
        tokens.has(folded) &&
        (!NAME_PARTICLES.has(folded) || /^\p{Lu}/u.test(part))
      );
    });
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
      if (!NAME_GAP_RE.test(gap)) {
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
  /(?<=^|[\s<>()[\]{},;:|])[^\s<>()[\]{},;:|@]{1,64}@[^\s<>()[\]{},;|@/]+\.(?:xn--[a-z0-9-]{2,}|\p{L}\p{M}*\p{L}[\p{L}\p{M}]*)/giu;
// Correo partido por espacios; exige un dominio conocido para no tocar «@pytest.fixture».
const SPACED_EMAIL_RE =
  /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]{1,64}\s{0,3}@\s{0,3}[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*\s?\.(?:com|net|org|dev|io|me|es|mx|co|ar|cl|pe|edu)(?![\p{L}\p{M}\p{N}])/giu;
const INLINE_URL_RE =
  /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|dev|io|me|es|mx|co|ar|cl|pe)\/[^\s<>()]+/giu;
const INLINE_DOMAIN_RE =
  /\b(?:[\p{L}0-9-]+\.)+(?:com|net|org|dev|io|me|es|mx|co|ar|cl|pe)\b/giu;
const INLINE_HANDLE_RE = /(?<![\p{L}\p{N}_/])@[\p{L}\p{N}_.-]{2,}/gu;
const INLINE_PHONE_RE =
  /(?<![\p{L}\p{N}.,])(?:\+\d{1,3}[\s.\-\u2010-\u2015\u2212]?)?(?:\(\d{1,4}\)[\s.\-\u2010-\u2015\u2212]?)?\d(?:[\s.\-\u2010-\u2015\u2212]?\d){6,14}(?![\p{L}\p{N}]|[.,]\d)/gu;

// Frases que presentan un dominio como propio.
const OWN_SITE_CUE_RE =
  /\bmis?\s+(?:web|sitio|p[aá]gina|blog|portafolio|portfolio|perfil|cv|correo)(?!\p{L})|\b(?:portafolio|portfolio|web|sitio)\s*:|\b(?:portafolio|portfolio)(?=\s+[\p{L}\p{N}-]+\.\p{L})|\bcontacto\s*(?::|por\b)|\b(?:cont[aá]ct[ae]me|escr[ií]beme|s[ií]gueme|encu[eé]ntrame|vis[ií]tame)(?!\p{L})/iu;
const HANDLE_CUE_RE =
  /\b(?:telegram|instagram|twitter|discord|skype|tiktok|contacto|sígueme|escríbeme|mi (?:github|gitlab|linkedin))(?!\p{L})/iu;
const CODE_AT_KEYWORDS = new Set([
  "property", "staticmethod", "classmethod", "dataclass", "media", "keyframes", "import",
]);

function isIpv4(candidate: string): boolean {
  const parts = candidate.split(".");
  return (
    parts.length === 4 &&
    parts.every(
      (part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255,
    )
  );
}

/** «15.000.000» o «150 000 000»; «612.345.678» y «612 345 000» pueden ser teléfonos. */
function isQuantity(candidate: string): boolean {
  return (
    /^\d{1,2}(?:[. ]\d{3})+$/.test(candidate) ||
    /(?:[. ]000){2}$|000000$/.test(candidate)
  );
}

function isPhoneLike(candidate: string, before: string, after: string): boolean {
  const normalized = candidate.replace(/[\u2010-\u2015\u2212]/g, "-");
  const digits = normalized.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    return false;
  }
  if (
    normalized.startsWith("+") ||
    hasPhoneContactContext(before, after, normalized)
  ) {
    return true;
  }
  return !(
    isDateOrYearSpan(normalized) ||
    /^(?:19|20)\d{2}\s(?:19|20)\d{2}$/.test(normalized) ||
    isIpv4(normalized) ||
    isQuantity(normalized)
  );
}

// Ante la duda con un contacto, se quita: la persona revisa el mensaje y puede editarlo.
function redactContacts(text: string, tokens: ReadonlySet<string>): string {
  const mentionsName = (value: string) => {
    const folded = foldAccents(value);
    return [...tokens].some(
      (token) => token.length >= 3 && folded.includes(token),
    );
  };
  // Si ocupa él solo un tramo de cabecera.
  const alone = (match: string, offset: number, whole: string) =>
    /(?:^|[|·•])\s*$/.test(whole.slice(0, offset)) &&
    /^\s*(?:$|[|·•])/.test(whole.slice(offset + match.length));
  const domain = (match: string, offset: number, whole: string) => {
    const lower = match === match.toLowerCase();
    // En minúsculas, solo «.io» y «.net» suelen ser tecnología; el resto, sitios.
    const site =
      lower &&
      (!/\.(?:io|net)$/.test(match) ||
        /\.(?:github|gitlab)\.io$/.test(match) ||
        alone(match, offset, whole));
    return site ||
      mentionsName(match) ||
      /\.(?:dev|me)$/i.test(match) ||
      OWN_SITE_CUE_RE.test(whole)
      ? CONTACT_PLACEHOLDER
      : match;
  };
  const handle = (match: string, offset: number, whole: string) => {
    const name = match.slice(1).replace(/[.-]+$/, "");
    const after = whole.charAt(offset + match.length);
    // «@angular/core», «@Component» y «@media» son código, no alias.
    const code =
      after === "/" ||
      after === "(" ||
      (!HANDLE_CUE_RE.test(whole) &&
        !alone(match, offset, whole) &&
        (/^\p{Lu}/u.test(name) || CODE_AT_KEYWORDS.has(name)));
    return after !== "/" && (mentionsName(name) || !code)
      ? CONTACT_PLACEHOLDER + match.slice(name.length + 1)
      : match;
  };
  return text
    .replace(INLINE_EMAIL_RE, CONTACT_PLACEHOLDER)
    .replace(SPACED_EMAIL_RE, CONTACT_PLACEHOLDER)
    .replace(INLINE_URL_RE, CONTACT_PLACEHOLDER)
    .replace(INLINE_DOMAIN_RE, domain)
    .replace(INLINE_HANDLE_RE, handle)
    .replace(INLINE_PHONE_RE, (match, offset: number, whole: string) =>
      isPhoneLike(
        match,
        whole.slice(Math.max(0, offset - 48), offset),
        whole.slice(offset + match.length, offset + match.length + 24),
      )
        ? CONTACT_PLACEHOLDER
        : match,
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
