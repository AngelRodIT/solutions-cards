import {
  containsEmail,
  containsObviousAddress,
  containsPhoneNumber,
  containsUrlOrSocialLink,
  isContactInfoLine,
  stripContactFragments,
} from "../cv/contact-filter.ts";
import type { TutorReviewInput } from "./types.ts";

export const REDACTED_EMAIL_MARKER = "[correo omitido]";
export const REDACTED_PHONE_MARKER = "[teléfono omitido]";
export const REDACTED_LINK_MARKER = "[enlace omitido]";
export const REDACTED_ADDRESS_MARKER = "[dirección omitida]";
export const REDACTED_CONTACT_MARKER = "[contacto omitido]";

const INLINE_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,10}\b/gi;
const INLINE_SPLIT_EMAIL_RE =
  /\b[A-Z0-9._%+-]+@[A-Z0-9-]+(?:[ \t]+[A-Z0-9-]+){1,3}\.[A-Z]{2,10}\b/gi;
const INLINE_URL_RE =
  /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|portafolio\.|portfolio\.)\S*/gi;
const INLINE_BARE_DOMAIN_PATH_RE =
  /\b[a-z0-9-]{2,}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+/gi;
const UNICODE_HORIZONTAL_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const UNICODE_DASH_RE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

/** Normalización 1:1 de espacios y guiones Unicode a ASCII (conserva índices exactos). */
function normalizeUnicodeSpacesAndDashes(text: string): string {
  return text.replace(UNICODE_HORIZONTAL_SPACE_RE, " ").replace(UNICODE_DASH_RE, "-");
}

const INLINE_LABELED_PHONE_RE =
  /\b(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp)[ \t]*(?:[:\-][ \t]*)?\+?(?:[\d().\-][ \t]*){7,20}/gi;
const STANDALONE_PHONE_CANDIDATE_RE =
  /(?<![\p{L}\d@/_])(?:\+(?=[ \t]*[\d(])[ \t]*(?:\d{1,3}[ \t.\-]*)?)?(?:\(\d{1,4}\)[ \t.\-]?|\d{1,15})(?:(?:[ \t]*[.\-][ \t]*|[ \t]+)(?:\(\d{1,4}\)[ \t.\-]?|\d{1,15})){0,6}(?![\p{L}\d])/gu;

const YEAR_RANGE_RE = /^(?:19|20)\d{2}[ \t]*-[ \t]*(?:19|20)\d{2}$/;
const ISO_OR_DOT_DATE_RE = /^(?:19|20)\d{2}([.\-])(?:0[1-9]|1[0-2])\1(?:0[1-9]|[12]\d|3[01])$/;
const DATE_OR_YEAR_RANGE_PREFIX_RE =
  /^(?:(?:19|20)\d{2}[.\-](?:0[1-9]|1[0-2])[.\-](?:0[1-9]|[12]\d|3[01])|(?:19|20)\d{2}[ \t]*-[ \t]*(?:19|20)\d{2})[ \t]+/;
const DMY_OR_MDY_DATE_RE =
  /^(?:(?:0[1-9]|[12]\d|3[01])([.\-])(?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])([.\-])(?:0[1-9]|[12]\d|3[01]))(?:\1|\2)(?:19|20)\d{2}$/;
const COMPACT_YYYYMMDD_RE = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
const IPV4_RE = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const CALVER_VERSION_RE = /^(?:19|20)\d{2}\.\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/;
const DOTTED_VERSION_SHAPE_RE = /^\d{1,4}(?:\.\d{1,4}){2,3}$/;
const VERSION_PREFIX_CONTEXT_RE =
  /(?:\b(?:v|ver|version|versi[oó]n|release|build|tag|patch|hotfix|sdk|runtime|engine|kernel|os)|(?:upgrad(?:e|ed|ing)|updat(?:e|ed|ing)|migrat(?:e|ed|ing)|downgrad(?:e|ed|ing)|bump(?:ed|ing)?)[ \t]+(?:from|to)|from[ \t]+\d{1,4}(?:\.\d{1,4}){1,3}[ \t]+to)[ \t:=#-]*$/i;
const PHONE_PREFIX_CONTEXT_RE =
  /\b(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp|call|ll[aá]mame|reach\s+me(?:\s+at)?|number|n[uú]mero)[ \t:=#-]*$/i;
const DOT_THOUSANDS_RE = /^[1-9]\d{0,2}(?:\.\d{3}){2,4}$/;
const SPACE_THOUSANDS_RE = /^[1-9]\d{0,2}(?:[ \t]\d{3}){2,4}$/;
const CURRENCY_PREFIX_RE = /(?:\$|€|£|\b(?:USD|EUR|MXN|GBP))[ \t]*$/i;
const PLURAL_UNIT_FOLLOW_RE = /^[ \t]+([\p{L}]{3,}s)\b/u;
const NON_QUANTITY_TRAILING_VERBS = new Set([
  "works", "is", "was", "has", "does", "goes", "comes", "stays", "remains", "belongs", "equals",
  "means", "seems", "appears", "runs", "takes", "gives", "makes", "needs", "uses", "shows",
  "starts", "ends", "contains", "includes", "helps", "lets", "gets", "keeps", "calls", "rings",
  "connects", "reaches", "answers",
]);
const METRIC_SUFFIX_RE =
  /^[ \t]*(?:rows|records|users|requests|events|orders|messages|queries|items|bytes|dollars|euros|usd|eur|usuarios|registros|consultas|pedidos|eventos|visitas|transacciones|peticiones)\b/i;

function isPluralQuantityNoun(afterContext: string): boolean {
  if (METRIC_SUFFIX_RE.test(afterContext)) return true;
  const match = PLURAL_UNIT_FOLLOW_RE.exec(afterContext);
  if (!match) return false;
  const word = match[1]!.toLowerCase();
  return !NON_QUANTITY_TRAILING_VERBS.has(word);
}

function isIpv4Address(raw: string): boolean {
  if (!IPV4_RE.test(raw)) return false;
  return raw.split(".").every((octet) => Number(octet) <= 255);
}

function isStandalonePhoneCandidate(raw: string, fullText: string, startIndex: number): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return false;

  const hasPlus = raw.startsWith("+");
  const hasParens = raw.includes("(");
  if (hasPlus || hasParens) return true;

  if (
    YEAR_RANGE_RE.test(raw) ||
    ISO_OR_DOT_DATE_RE.test(raw) ||
    DATE_OR_YEAR_RANGE_PREFIX_RE.test(raw) ||
    DMY_OR_MDY_DATE_RE.test(raw) ||
    COMPACT_YYYYMMDD_RE.test(raw)
  ) {
    return false;
  }

  if (isIpv4Address(raw)) return false;

  const beforeContext = fullText.slice(Math.max(0, startIndex - 40), startIndex);
  const hasPhoneContext = PHONE_PREFIX_CONTEXT_RE.test(beforeContext);

  if (!hasPhoneContext && CALVER_VERSION_RE.test(raw)) {
    return false;
  }
  if (DOTTED_VERSION_SHAPE_RE.test(raw) && VERSION_PREFIX_CONTEXT_RE.test(beforeContext)) {
    return false;
  }

  if (!hasPhoneContext) {
    if (DOT_THOUSANDS_RE.test(raw)) return false;
    if (SPACE_THOUSANDS_RE.test(raw)) {
      const afterContext = fullText.slice(startIndex + raw.length, startIndex + raw.length + 28);
      const groups = raw.split(/[ \t]+/);
      const endsWithZeroTriple = groups[groups.length - 1] === "000";
      const billionLike = groups.length >= 4 && groups[0]!.length <= 2;
      if (
        endsWithZeroTriple ||
        billionLike ||
        CURRENCY_PREFIX_RE.test(beforeContext) ||
        isPluralQuantityNoun(afterContext)
      ) {
        return false;
      }
    }
  }

  return true;
}

export function containsStandalonePhoneNumber(text: string): boolean {
  const normalized = normalizeUnicodeSpacesAndDashes(text);
  STANDALONE_PHONE_CANDIDATE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STANDALONE_PHONE_CANDIDATE_RE.exec(normalized)) !== null) {
    if (isStandalonePhoneCandidate(match[0], normalized, match.index)) {
      STANDALONE_PHONE_CANDIDATE_RE.lastIndex = 0;
      return true;
    }
  }
  return false;
}

function redactStandalonePhones(text: string): string {
  const normalized = normalizeUnicodeSpacesAndDashes(text);
  STANDALONE_PHONE_CANDIDATE_RE.lastIndex = 0;
  const spans: Array<{ start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = STANDALONE_PHONE_CANDIDATE_RE.exec(normalized)) !== null) {
    if (isStandalonePhoneCandidate(match[0], normalized, match.index)) {
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  if (spans.length === 0) return text;
  let cursor = 0;
  const chunks: string[] = [];
  for (const span of spans) {
    chunks.push(text.slice(cursor, span.start), REDACTED_PHONE_MARKER);
    cursor = span.end;
  }
  chunks.push(text.slice(cursor));
  return chunks.join("");
}

function redactLabeledPhones(text: string): string {
  const normalized = normalizeUnicodeSpacesAndDashes(text);
  INLINE_LABELED_PHONE_RE.lastIndex = 0;
  const spans: Array<{ start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = INLINE_LABELED_PHONE_RE.exec(normalized)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  if (spans.length === 0) return text;
  let cursor = 0;
  const chunks: string[] = [];
  for (const span of spans) {
    chunks.push(text.slice(cursor, span.start), REDACTED_PHONE_MARKER);
    cursor = span.end;
  }
  chunks.push(text.slice(cursor));
  return chunks.join("");
}
const INLINE_POSTAL_CODE_RE =
  /\b(?:c\.?[ \t]*p\.?|c[oó]digo[ \t]+postal|zip(?:[ \t]+code)?)[ \t]*[:#]?[ \t]*\d{4,6}\b/gi;
const INLINE_SPANISH_STREET_RE =
  /(?:calle|c\/|av\.|avenida|carrera|cra\.|kr\.|blvd\.|boulevard|paseo|calzada)[ \t]+(?:(?:de|del|la|las|los)[ \t]+)?[\p{L}\d.]{2,30}(?:[ \t]+[\p{L}\d.]{1,25}){0,3}[ \t]+(?:(?:n[oº°.]?|#)[ \t]*)?\d{1,5}(?:[a-zA-Z]|-\d{1,4})?/giu;
const INLINE_ENGLISH_STREET_RE =
  /\b\d{1,5}[ \t]+(?:[NSEW]\.?[ \t]+)?[A-Z][\p{L}'-]+(?:[ \t]+[A-Z][\p{L}'-]+){0,3}[ \t]+(?:Street|St\.|Avenue|Ave\.|Road|Rd\.|Drive|Dr\.|Lane|Ln\.|Boulevard|Blvd\.|Court|Ct\.)/gu;

// Usuario de red social junto a red o palabra de contacto (tiempo lineal, sin espacios solapados).
// El lookahead negativo (?![/A-Za-z0-9._-]) preserva paquetes con ámbito como `@angular/core`,
// y exigir red o palabra de contacto preserva decoradores técnicos como `@Injectable`.
const SOCIAL_NETWORK_OR_CONTACT =
  "(?:telegram|tg|whatsapp|wa|instagram|ig|insta|twitter|discord|slack|tiktok|threads|snapchat|signal|skype|linkedin|github|gitlab|mastodon|bluesky|cont[aá]ct(?:o|ame)?|escr[ií]beme|mensaj[ea]\\w*|message|usuario|handle|dm|reach[ \\t]+me|find[ \\t]+me|follow[ \\t]+me|x(?=[ \\t]*(?:[:\\-/(\"'«\\[]+[ \\t]*)?@))";

const SOCIAL_NETWORK_ONLY =
  "(?:telegram|tg|whatsapp|wa|instagram|ig|insta|twitter|discord|slack|tiktok|threads|snapchat|signal|skype|linkedin|github|gitlab|mastodon|bluesky)";

const HANDLE_CORE = "@[A-Za-z0-9_][A-Za-z0-9._-]{1,38}(?![\\/A-Za-z0-9._-])";
const WRAPPED_HANDLE = `(?:\\([ \\t]*${HANDLE_CORE}[ \\t]*\\)|\\[[ \\t]*${HANDLE_CORE}[ \\t]*\\]|"${HANDLE_CORE}"|'${HANDLE_CORE}'|«${HANDLE_CORE}»|${HANDLE_CORE})`;

// Separador determinista sin alternativas solapadas de espacio (evita retroceso catastrófico).
const LINEAR_SEP = "(?:[ \\t]*[:;\\-–—/][ \\t]*|[ \\t]+)";
const OPTIONAL_CONNECTOR = `(?:(?:me[ \\t]+)?(?:at|on|en|a|is|es|via|por)${LINEAR_SEP})?`;

const SOCIAL_HANDLE_AFTER_CONTEXT_RE = new RegExp(
  `\\b${SOCIAL_NETWORK_OR_CONTACT}${LINEAR_SEP}${OPTIONAL_CONNECTOR}${WRAPPED_HANDLE}`,
  "gi",
);

const SOCIAL_HANDLE_BEFORE_NETWORK_RE = new RegExp(
  `${WRAPPED_HANDLE}(?:[ \\t]+(?:on|en|via|por)[ \\t]+${SOCIAL_NETWORK_ONLY}\\b|[ \\t]*\\([ \\t]*${SOCIAL_NETWORK_ONLY}[ \\t]*\\)|[ \\t]*[:\\-/][ \\t]*${SOCIAL_NETWORK_ONLY}\\b)`,
  "gi",
);

export function containsSocialHandle(text: string): boolean {
  SOCIAL_HANDLE_AFTER_CONTEXT_RE.lastIndex = 0;
  SOCIAL_HANDLE_BEFORE_NETWORK_RE.lastIndex = 0;
  return SOCIAL_HANDLE_AFTER_CONTEXT_RE.test(text) || SOCIAL_HANDLE_BEFORE_NETWORK_RE.test(text);
}

/**
 * Sustituye correos, teléfonos, enlaces, direcciones y usuarios de redes sociales detectados
 * por marcas neutras antes de enviar cualquier texto al modelo.
 * Conserva paquetes con ámbito (`@angular/core`), decoradores (`@Injectable`) y el nombre personal
 * en la respuesta (parte de presentarse).
 */
export function redactContactInfo(text: string): string {
  const hasCvContact = isContactInfoLine(text);
  const hasSocial = containsSocialHandle(text);
  const hasStandalonePhone = containsStandalonePhoneNumber(text);
  if (!hasCvContact && !hasSocial && !hasStandalonePhone) {
    return text;
  }

  let result = text;

  if (containsEmail(result)) {
    result = result
      .replace(INLINE_EMAIL_RE, REDACTED_EMAIL_MARKER)
      .replace(INLINE_SPLIT_EMAIL_RE, REDACTED_EMAIL_MARKER);
  }

  if (containsSocialHandle(result)) {
    result = result
      .replace(SOCIAL_HANDLE_AFTER_CONTEXT_RE, REDACTED_CONTACT_MARKER)
      .replace(SOCIAL_HANDLE_BEFORE_NETWORK_RE, REDACTED_CONTACT_MARKER);
  }

  if (containsUrlOrSocialLink(result)) {
    result = result
      .replace(INLINE_URL_RE, REDACTED_LINK_MARKER)
      .replace(INLINE_BARE_DOMAIN_PATH_RE, REDACTED_LINK_MARKER);
  }

  if (containsPhoneNumber(result) || containsStandalonePhoneNumber(result)) {
    result = redactLabeledPhones(result);
    result = redactStandalonePhones(result);
    if (containsPhoneNumber(result)) {
      result = REDACTED_PHONE_MARKER;
    }
  }

  if (containsObviousAddress(result)) {
    result = result
      .replace(INLINE_POSTAL_CODE_RE, REDACTED_ADDRESS_MARKER)
      .replace(INLINE_SPANISH_STREET_RE, REDACTED_ADDRESS_MARKER)
      .replace(INLINE_ENGLISH_STREET_RE, REDACTED_ADDRESS_MARKER);
  }

  // Salvaguarda final apoyada directamente en `stripContactFragments` de `src/lib/cv/`.
  if (isContactInfoLine(result)) {
    const stripped = stripContactFragments(result);
    if (stripped.omittedFragments.length > 0) {
      for (const fragment of stripped.omittedFragments) {
        if (fragment.length > 0 && result.includes(fragment)) {
          result = result.replace(fragment, REDACTED_CONTACT_MARKER);
        }
      }
    }
    if (isContactInfoLine(result)) {
      result = stripped.keptText.length > 0
        ? `${stripped.keptText} ${REDACTED_CONTACT_MARKER}`.trim()
        : REDACTED_CONTACT_MARKER;
    }
  }

  return result.replace(/\s{2,}/g, " ").trim();
}

export function sanitizeTutorReviewInput(input: TutorReviewInput): TutorReviewInput {
  return Object.freeze({
    ...input,
    question: redactContactInfo(input.question),
    confirmedFacts: Object.freeze(
      input.confirmedFacts.map((fact) =>
        Object.freeze({
          ...fact,
          text: redactContactInfo(fact.text),
        }),
      ),
    ),
    answerText: redactContactInfo(input.answerText),
  });
}

export interface PreparedModelInput {
  /** Entrada saneada con identificadores opacos de servidor (`h1`, `h2`...) sin IDs del cliente. */
  readonly aliasedInput: TutorReviewInput;
  /** Mapa para traducir `h1`, `h2`... de vuelta al identificador original del cliente. */
  readonly modelIdToClientId: ReadonlyMap<string, string>;
}

/**
 * Sanea pregunta, hechos y respuesta, y sustituye los identificadores de hechos enviados por el
 * cliente por alias internos opacos (`h1`, `h2`...) para evitar filtrar datos en los IDs.
 */
export function prepareInputForModel(input: TutorReviewInput): PreparedModelInput {
  const sanitized = sanitizeTutorReviewInput(input);
  const modelIdToClientId = new Map<string, string>();
  const aliasedFacts = sanitized.confirmedFacts.map((fact, index) => {
    const aliasId = `h${index + 1}`;
    modelIdToClientId.set(aliasId, fact.id);
    return Object.freeze({
      id: aliasId,
      attribution: fact.attribution,
      text: fact.text,
    });
  });

  return Object.freeze({
    aliasedInput: Object.freeze({
      ...sanitized,
      confirmedFacts: Object.freeze(aliasedFacts),
    }),
    modelIdToClientId,
  });
}
