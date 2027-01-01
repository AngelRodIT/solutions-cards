/**
 * Filtra datos de contacto evidentes (correo, teléfono, enlaces y dirección física)
 * para que no se propongan como hechos personales de experiencia.
 */

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;

const URL_RE =
  /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|portafolio\.|portfolio\.)\S*/i;

const BARE_DOMAIN_PATH_RE =
  /\b[a-z0-9-]{2,}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+/i;

const CONTACT_LABEL_RE =
  /^\s*(?:correo|e-?mail|tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp|direcci[oó]n|address|ubicaci[oó]n|location|residencia|linkedin|github|gitlab|web|sitio\s+web|portfolio|portafolio)\s*[:\-]/i;

const ADDRESS_STREET_RE =
  /(?:^|[\s,·|])(?:calle|c\/|av\.|avenida|carrera|cra\.|kr\.|blvd\.|boulevard|paseo|calzada|col\.|colonia|fracc\.|depto\.|departamento|apt\.?|piso\s+\d|c\.p\.|cp\s+\d{4,5}|c[oó]digo\s+postal|zip\s*\d{4,5}|street|st\.|ave\.|road|rd\.|drive|dr\.|lane|ln\.|suite\s+\d)(?=$|[\s,.;:|])/i;

const ADDRESS_NUMBER_CITY_RE =
  /\b(?:calle|av\.|avenida|carrera|cra\.|blvd\.|paseo|street|road|drive)\s+[\p{L}\s]{2,40}\s+(?:n[oº°.]?\s*)?\d{1,5}\b/iu;

const PHONE_CANDIDATE_RE =
  /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\b\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}\b/g;

const DATE_RANGE_RE = /^(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}$/;

export function containsEmail(text: string): boolean {
  return EMAIL_RE.test(text);
}

export function containsUrlOrSocialLink(text: string): boolean {
  return URL_RE.test(text) || BARE_DOMAIN_PATH_RE.test(text);
}

export function containsPhoneNumber(text: string): boolean {
  const matches = text.match(PHONE_CANDIDATE_RE);
  if (matches === null) {
    return false;
  }
  for (const candidate of matches) {
    const trimmed = candidate.trim();
    if (DATE_RANGE_RE.test(trimmed)) {
      continue;
    }
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) {
      return true;
    }
  }
  return false;
}

export function containsObviousAddress(text: string): boolean {
  return ADDRESS_STREET_RE.test(text) || ADDRESS_NUMBER_CITY_RE.test(text);
}

export function isContactInfoLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return (
    CONTACT_LABEL_RE.test(trimmed) ||
    containsEmail(trimmed) ||
    containsUrlOrSocialLink(trimmed) ||
    containsPhoneNumber(trimmed) ||
    containsObviousAddress(trimmed)
  );
}
