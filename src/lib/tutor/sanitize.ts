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
const INLINE_LABELED_PHONE_RE =
  /\b(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp)[ \t]*(?:[:\-][ \t]*)?\+?(?:[\d().\-][ \t]*){7,20}/gi;
const INLINE_INTERNATIONAL_PHONE_RE =
  /(?<!\w)\+\d{1,3}[ .-]?(?:\(\d{1,4}\)[ .-]?)?\d{2,4}(?:[ .-]\d{2,4}){1,3}\b/g;
const INLINE_PAREN_PHONE_RE = /\(\d{2,4}\)[ .-]?\d{3,4}[ .-]?\d{3,4}\b/g;
const INLINE_HYPHEN_PHONE_RE = /\b\d{2,4}-\d{3,4}-\d{3,4}\b/g;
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
  if (!hasCvContact && !hasSocial) {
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

  if (containsPhoneNumber(result)) {
    result = result
      .replace(INLINE_LABELED_PHONE_RE, REDACTED_PHONE_MARKER)
      .replace(INLINE_INTERNATIONAL_PHONE_RE, REDACTED_PHONE_MARKER)
      .replace(INLINE_PAREN_PHONE_RE, REDACTED_PHONE_MARKER)
      .replace(INLINE_HYPHEN_PHONE_RE, REDACTED_PHONE_MARKER);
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
