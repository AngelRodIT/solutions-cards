/**
 * Detecta y separa datos de contacto evidentes (correo, teléfono, enlaces y dirección física)
 * exigiendo estructura real para no ocultar experiencia laboral.
 * Ante la duda, conserva el texto para que la persona decida en Hechos.
 */

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,10}\b/i;

// Correo partido por un salto de línea o espacio dentro del dominio (ej. "omar.velez@exam ple.org")
const SPLIT_EMAIL_RE =
  /\b[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\s+[A-Z0-9-]+)+\.[A-Z]{2,10}\b/i;

const URL_RE =
  /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|portafolio\.|portfolio\.)\S*/i;

const BARE_DOMAIN_PATH_RE =
  /\b[a-z0-9-]{2,}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+/i;

const EMBEDDED_URL_WITH_PREP_RE =
  /(?:\b(?:en|desde|v[ií]a|a\s+trav[eé]s\s+de|in|on|at|from|via)\s+)?\b((?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|portafolio\.|portfolio\.)\S*|[a-z0-9-]{2,}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+)/gi;

const PURE_PROFILE_LINK_FILLER_RE =
  /^(?:visita|ver|consulta|mira|mi|my|visit|see|check(?:\s+out)?|view)?\s*(?:mi\s+|my\s+)?(?:perfil|portafolio|portfolio|repositorio|repo|sitio|web|p[aá]gina|cuenta|blog|linkedin|github|gitlab|contacto|enlace|link)\.?$/i;

// Señales más estrictas para lo que se rescata de una línea con dirección web:
// ante la duda se omite la frase entera, que la persona puede recuperar.
const YEAR_RANGE_RE = /\b(?:19|20)\d{2}\s*[-–—a/]\s*(?:19|20)\d{2}\b/g;
const LOOSE_PHONE_RE = /(?:\d[\s().\-]{0,2}){7,}/;
const OBFUSCATED_EMAIL_RE = /\barroba\b|[[(]\s*at\s*[\])]/i;
const HANDLE_RE = /(?:^|[\s(:])@[a-z0-9_.-]{2,}/i;
const CONTACT_CUE_RE =
  /\b(?:ll[aá]m[ae](?:me|nos)|ll[aá]menme|escr[ií]b[ae](?:me|nos)|cont[aá]ct[ae](?:me|nos)|cont[aá]ctenme|(?:call|contact|reach|text|e-?mail|dm)\s+me|(?:mi|my)\s+(?:usuario|user(?:name)?|alias|handle|nick|n[uú]mero|tel[eé]fono|celular|m[oó]vil|correo|number|phone|e-?mail)|(?:usuario|username|alias|handle|nick)\s*:)/i;

// Etiqueta que queda colgando al separar el número: «…, tel.» o «… (cel.»
const DANGLING_PHONE_LABEL_RE = /\s*[(,;:–—-]\s*(?:tel|cel)\.\s*$/i;

const EXPLICIT_CONTACT_LABEL_RE =
  /^\s*(?:correo(?:\s+electr[oó]nico)?|e-?mail|tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp|direcci[oó]n|domicilio|address|ubicaci[oó]n|location|residencia|linkedin|github|gitlab|web|sitio\s+web|portfolio|portafolio)\s*[:\-]/i;

// "Contact" / "Contacto" al inicio seguido de correo, enlace, teléfono o dirección
const LEADING_CONTACT_PREFIX_RE =
  /^\s*contact(?:o)?(?:\s*[:\-]|\s+(?=[^\s]*@|\+?\d|https?:\/\/|www\.|(?:github|linkedin|gitlab)\.|[a-z0-9-]+\.[a-z]{2,}\/))/i;

// Código postal explícito con 4 a 6 dígitos
const POSTAL_CODE_RE =
  /\b(?:c\.?\s*p\.?|c[oó]digo\s+postal|zip(?:\s+code)?)\s*[:#]?\s*\d{4,6}\b/i;

// Dirección en español: tipo de vía + nombre + número de edificio/inmueble
const SPANISH_STREET_ADDRESS_RE =
  /(?:^|[\s,·|])(?:calle|c\/|av\.|avenida|carrera|cra\.|kr\.|blvd\.|boulevard|paseo|calzada)\s+(?:de\s+|del\s+|la\s+|las\s+|los\s+)?[\p{L}\d.]{2,30}(?:\s+[\p{L}\d.]{1,25}){0,3}\s+(?:n[oº°.]?\s*|#\s*)?\d{1,5}(?:[a-zA-Z]|-\d{1,4})?(?=$|[\s,.;:|])/iu;

// Dirección en inglés: número de edificio + nombre de vía + sufijo (Street, Ave., Drive, Road…)
const ENGLISH_STREET_ADDRESS_RE =
  /\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+){0,3}\s+(?:Street|St\.|Avenue|Ave\.|Road|Rd\.|Drive|Dr\.|Lane|Ln\.|Boulevard|Blvd\.|Court|Ct\.)(?=$|[\s,.;:|])/u;

// Colonia / apartamento / departamento / piso SOLO cuando lleva identificador numérico de inmueble
const NEIGHBORHOOD_OR_UNIT_ADDRESS_RE =
  /(?:^|[\s,·|])(?:(?:col\.|colonia|fracc\.)\s+[\p{L}\s]{2,30},\s*(?:c\.?\s*p\.?\s*\d{4,6}|[\p{L}\s]{2,25})|(?:depto\.?|departamento|apt\.?|suite|piso)\s*(?:#|n[oº°.]?)?\s*\d{1,4}[a-zA-Z]?(?=$|[\s,.;:|]))/iu;

// Teléfono con etiqueta explícita
const LABELED_PHONE_RE =
  /\b(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp)\s*[:\-]?\s*\+?[\d\s().\-]{7,20}/i;

// Teléfono internacional con prefijo '+'
const INTERNATIONAL_PHONE_RE =
  /(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,4}){1,3}\b/;

// Teléfono con lada/código de área entre paréntesis
const PAREN_PHONE_RE = /\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/;

// Teléfono con guiones en 3 grupos (ej. 55-1234-5678 o 555-234-5678)
const HYPHEN_PHONE_RE = /\b\d{2,4}-\d{3,4}-\d{3,4}\b/;

// Línea o segmento compuesto solo por un número telefónico (sin texto de métricas/registros)
const STANDALONE_PHONE_RE =
  /^(?:tel\.?\s*)?(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}$/i;

const THOUSANDS_NUMBER_RE = /^\d{1,3}(?:\.\d{3}){2,}$/;
const DATE_RANGE_RE = /^(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}$/;

export function containsEmail(text: string): boolean {
  return EMAIL_RE.test(text) || SPLIT_EMAIL_RE.test(text);
}

export function containsUrlOrSocialLink(text: string): boolean {
  return URL_RE.test(text) || BARE_DOMAIN_PATH_RE.test(text);
}

export function containsPhoneNumber(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return false;
  }

  if (LABELED_PHONE_RE.test(trimmed)) {
    return true;
  }

  if (
    INTERNATIONAL_PHONE_RE.test(trimmed) ||
    PAREN_PHONE_RE.test(trimmed) ||
    HYPHEN_PHONE_RE.test(trimmed)
  ) {
    return true;
  }

  if (
    STANDALONE_PHONE_RE.test(trimmed) &&
    !THOUSANDS_NUMBER_RE.test(trimmed) &&
    !DATE_RANGE_RE.test(trimmed)
  ) {
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) {
      return true;
    }
  }

  return false;
}

export function containsObviousAddress(text: string): boolean {
  return (
    POSTAL_CODE_RE.test(text) ||
    SPANISH_STREET_ADDRESS_RE.test(text) ||
    ENGLISH_STREET_ADDRESS_RE.test(text) ||
    NEIGHBORHOOD_OR_UNIT_ADDRESS_RE.test(text)
  );
}

export function isContactInfoLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return (
    EXPLICIT_CONTACT_LABEL_RE.test(trimmed) ||
    LEADING_CONTACT_PREFIX_RE.test(trimmed) ||
    containsEmail(trimmed) ||
    containsUrlOrSocialLink(trimmed) ||
    containsPhoneNumber(trimmed) ||
    containsObviousAddress(trimmed)
  );
}

function hasContactCue(text: string): boolean {
  return (
    OBFUSCATED_EMAIL_RE.test(text) ||
    HANDLE_RE.test(text) ||
    CONTACT_CUE_RE.test(text)
  );
}

function hasContactSignal(text: string): boolean {
  return (
    containsEmail(text) ||
    containsPhoneNumber(text) ||
    hasContactCue(text) ||
    LOOSE_PHONE_RE.test(text.replace(YEAR_RANGE_RE, " "))
  );
}

export interface ContactStripResult {
  readonly keptFragments: readonly string[];
  readonly keptText: string;
  readonly omittedFragments: readonly string[];
}

/**
 * Elimina únicamente las frases o segmentos que contienen datos de contacto,
 * devolviendo cada fragmento restante por separado (sin fusionar partes separadas
 * por un contacto eliminado) y reportando los fragmentos omitidos.
 */
export function stripContactFragments(text: string): ContactStripResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { keptFragments: [], keptText: "", omittedFragments: [] };
  }
  if (!isContactInfoLine(trimmed)) {
    return {
      keptFragments: [trimmed],
      keptText: trimmed,
      omittedFragments: [],
    };
  }

  const keptFragments: string[] = [];
  const omittedFragments: string[] = [];
  const hasUrl = containsUrlOrSocialLink(trimmed);

  // Un paréntesis con contacto sale entero y deja intacto lo que lo rodea.
  const body = trimmed
    .replace(/\s*\(([^()]*)\)/g, (match, inner: string) => {
      if (!isContactInfoLine(inner) && !hasContactCue(inner)) {
        return match;
      }
      omittedFragments.push(inner.trim());
      return "";
    })
    .trim();

  const keep = (fragment: string) => {
    if (hasUrl && hasContactSignal(fragment)) {
      omittedFragments.push(fragment);
      return;
    }
    keptFragments.push(fragment.replace(DANGLING_PHONE_LABEL_RE, ""));
  };

  // 1. Separar por oraciones para conservar frases de experiencia junto a una frase con correo/teléfono
  const sentences = body
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  for (const sentence of sentences) {
    if (!isContactInfoLine(sentence)) {
      keep(sentence);
      continue;
    }

    // 2. Si la frase tiene separadores de cabecera (|, ·, •), separar por segmento literal
    if (/[|·•]/.test(sentence)) {
      const segments = sentence
        .split(/\s*[|·•]\s*/)
        .map((seg) => seg.trim())
        .filter((seg) => seg.length > 0);

      for (const seg of segments) {
        if (isContactInfoLine(seg)) {
          omittedFragments.push(seg);
        } else {
          keep(seg);
        }
      }
      continue;
    }

    // 3. Si la frase contiene una dirección web incrustada dentro de experiencia útil
    // (sin etiqueta de contacto, correo, teléfono ni dirección física), conserva la parte útil
    // y registra la dirección web en omitidos para que también pueda revisarse.
    if (
      containsUrlOrSocialLink(sentence) &&
      !EXPLICIT_CONTACT_LABEL_RE.test(sentence) &&
      !LEADING_CONTACT_PREFIX_RE.test(sentence) &&
      !containsEmail(sentence) &&
      !containsPhoneNumber(sentence) &&
      !containsObviousAddress(sentence)
    ) {
      const extractedUrls: string[] = [];
      let hadTrailingPeriodOnUrl = false;
      const withoutUrls = sentence.replace(
        EMBEDDED_URL_WITH_PREP_RE,
        (_fullMatch: string, urlCapture: string) => {
          const cleanedUrl = urlCapture.replace(/[.,;:)\]]+$/g, "");
          if (urlCapture.endsWith(".")) {
            hadTrailingPeriodOnUrl = true;
          }
          if (cleanedUrl.length > 0) {
            extractedUrls.push(cleanedUrl);
          }
          return urlCapture.endsWith(".") ? "." : " ";
        },
      );

      const cleanedUseful = withoutUrls
        .replace(/\(\s*\)/g, "")
        .replace(/\s+([.,;:!?])/g, "$1")
        .replace(/([.,;:!?]){2,}/g, "$1")
        .replace(/\s+/g, " ")
        .trim();

      const normalizedUseful =
        hadTrailingPeriodOnUrl &&
        cleanedUseful.length > 0 &&
        !/[.!?]$/.test(cleanedUseful)
          ? `${cleanedUseful}.`
          : cleanedUseful;

      const meaningfulWords = normalizedUseful
        .replace(/[.,;:!?()]/g, "")
        .split(/\s+/)
        .filter(Boolean);

      if (
        extractedUrls.length > 0 &&
        normalizedUseful.length >= 18 &&
        meaningfulWords.length >= 3 &&
        !PURE_PROFILE_LINK_FILLER_RE.test(normalizedUseful) &&
        !isContactInfoLine(normalizedUseful) &&
        !hasContactSignal(normalizedUseful)
      ) {
        keptFragments.push(normalizedUseful);
        for (const url of extractedUrls) {
          omittedFragments.push(url);
        }
        continue;
      }
    }

    omittedFragments.push(sentence);
  }

  return {
    keptFragments,
    keptText: keptFragments.join(" ").trim(),
    omittedFragments,
  };
}
