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
  /\b[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\s+[A-Z0-9-]+)+\.[A-Z]{2,10}\b/gi;
const INLINE_URL_RE =
  /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|portafolio\.|portfolio\.)\S*/gi;
const INLINE_BARE_DOMAIN_PATH_RE =
  /\b[a-z0-9-]{2,}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+/gi;
const INLINE_LABELED_PHONE_RE =
  /\b(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp)\s*[:\-]?\s*\+?[\d\s().\-]{7,20}/gi;
const INLINE_INTERNATIONAL_PHONE_RE =
  /(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,4}){1,3}\b/g;
const INLINE_PAREN_PHONE_RE = /\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g;
const INLINE_HYPHEN_PHONE_RE = /\b\d{2,4}-\d{3,4}-\d{3,4}\b/g;
const INLINE_POSTAL_CODE_RE =
  /\b(?:c\.?\s*p\.?|c[oó]digo\s+postal|zip(?:\s+code)?)\s*[:#]?\s*\d{4,6}\b/gi;
const INLINE_SPANISH_STREET_RE =
  /(?:calle|c\/|av\.|avenida|carrera|cra\.|kr\.|blvd\.|boulevard|paseo|calzada)\s+(?:de\s+|del\s+|la\s+|las\s+|los\s+)?[\p{L}\d.]{2,30}(?:\s+[\p{L}\d.]{1,25}){0,3}\s+(?:n[oº°.]?\s*|#\s*)?\d{1,5}(?:[a-zA-Z]|-\d{1,4})?/giu;
const INLINE_ENGLISH_STREET_RE =
  /\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+){0,3}\s+(?:Street|St\.|Avenue|Ave\.|Road|Rd\.|Drive|Dr\.|Lane|Ln\.|Boulevard|Blvd\.|Court|Ct\.)/gu;

/**
 * Sustituye correos, teléfonos, enlaces y direcciones detectados por el filtro de `src/lib/cv/`
 * por marcas neutras antes de enviar cualquier texto al modelo.
 * El nombre personal en la respuesta se conserva porque forma parte de presentarse.
 */
export function redactContactInfo(text: string): string {
  if (!isContactInfoLine(text)) {
    return text;
  }

  let result = text;

  if (containsEmail(result)) {
    result = result
      .replace(INLINE_EMAIL_RE, REDACTED_EMAIL_MARKER)
      .replace(INLINE_SPLIT_EMAIL_RE, REDACTED_EMAIL_MARKER);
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
