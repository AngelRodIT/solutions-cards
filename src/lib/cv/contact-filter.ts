/**
 * Detecta y separa datos de contacto evidentes (correo, teléfono, enlaces y dirección física)
 * exigiendo estructura real para no ocultar experiencia laboral.
 * Ante la duda, conserva el texto para que la persona decida en Hechos.
 */

// Las repeticiones van acotadas: sin tope, un texto largo se recorre al cuadrado.
// Admite letras Unicode en usuario y dominio, de cualquier longitud (también el superior).
const EMAIL_RE =
  /(?<![\p{L}\p{M}\p{N}])[\p{L}\p{M}\p{N}._%+-]{1,64}@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*\.(?:xn--[a-z0-9-]{2,}|\p{L}\p{M}*\p{L}[\p{L}\p{M}]*)(?![\p{L}\p{M}\p{N}])/iu;

// Correo partido por un salto de línea o espacio dentro del dominio (ej. "omar.velez@exam ple.org")
const SPLIT_EMAIL_RE =
  /(?<![\p{L}\p{M}\p{N}])[\p{L}\p{M}\p{N}._%+-]{1,64}@[\p{L}\p{M}\p{N}-]{1,63}(?:\s{1,3}[\p{L}\p{M}\p{N}-]{1,63}){1,4}\.(?:xn--[a-z0-9-]{2,}|\p{L}\p{M}*\p{L}[\p{L}\p{M}]*)(?![\p{L}\p{M}\p{N}])/iu;

const URL_RE =
  /\b(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|t\.me\/|wa\.me\/|discord\.gg\/|portafolio\.|portfolio\.)\S*/i;

const BARE_DOMAIN_PATH_RE =
  /\b[a-z0-9-]{2,63}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+/i;

const EMBEDDED_URL_WITH_PREP_RE =
  /(?:\b(?:en|desde|v[ií]a|a\s{1,3}trav[eé]s\s{1,3}de|in|on|at|from|via)\s{1,5})?\b((?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/|gitlab\.com\/|bitbucket\.org\/|behance\.net\/|dribbble\.com\/|medium\.com\/|x\.com\/|twitter\.com\/|t\.me\/|wa\.me\/|discord\.gg\/|portafolio\.|portfolio\.)\S*|[a-z0-9-]{2,63}\.(?:dev|io|me|com|net|org|es|mx|co|ar|cl|pe)\/\S+)/gi;

const PURE_PROFILE_LINK_FILLER_RE =
  /^(?:visita|ver|consulta|mira|mi|my|visit|see|check(?:\s+out)?|view)?\s*(?:mi\s+|my\s+)?(?:perfil|portafolio|portfolio|repositorio|repo|sitio|web|p[aá]gina|cuenta|blog|linkedin|github|gitlab|contacto|enlace|link)\.?$/i;

// Señales más estrictas para lo que se rescata de una línea con dirección web:
// ante la duda se omite la frase entera, que la persona puede recuperar.
const YEAR_RANGE_RE = /\b(?:19|20)\d{2}\s*[-–—a/]\s*(?:19|20)\d{2}\b/g;
// Una arroba, escrita con el signo o con palabras
const AT_SIGN_RE = /[@＠﹫]|\barroba\b|[[({<]\s*(?:at|arroba)\s*[\])}>]/i;
// Usuario con arroba, lo rodee el signo que lo rodee
const HANDLE_RE = /[@＠﹫]\s*[\p{L}\p{N}_]/u;

const SOCIAL_NETWORKS =
  "telegram|whats?app|discord|skype|signal|instagram|twitter|facebook|tiktok|snapchat|wechat|viber|mastodon|bluesky|threads|slack|twitch|youtube|reddit|messenger|kakaotalk";
const ACCOUNT_WORDS = `${SOCIAL_NETWORKS}|usuario|user(?:name)?|alias|handle|nick`;
// ana_dev, ana.perez, ana#1234, ana2026
const HANDLE_TOKEN = "\\p{L}+(?:(?:[._#-][\\p{L}\\p{N}]+)+|\\d+)";

const NAMED_HANDLE_RE = new RegExp(
  `\\b(?:${ACCOUNT_WORDS})\\b(?:\\s+(?:es|is))?[^\\p{L}\\p{N}]*${HANDLE_TOKEN}`,
  "iu",
);
const LABELED_HANDLE_RE = new RegExp(
  `\\b(?:${ACCOUNT_WORDS})\\b(?:\\s+(?:es|is))?\\s*[:=\\[({<«"“']\\s*${HANDLE_TOKEN}`,
  "iu",
);

// Junto a una dirección web, nombrar una red social o de mensajería ya es duda.
const SOCIAL_MENTION_RE = new RegExp(
  `\\b(?:${SOCIAL_NETWORKS}|tg|ig)\\b`,
  "i",
);
// En las plataformas de trabajo («GitHub Actions») hace falta además un usuario.
const PLATFORM_WORDS = `github|gitlab|bitbucket|linkedin|behance|dribbble|medium|slack|${ACCOUNT_WORDS}`;
const SIGNED_ACCOUNT_RE = new RegExp(
  `\\b(?:${PLATFORM_WORDS})\\b(?:\\s+id)?(?:\\s+(?:es|is|como|as))?\\s*[:=\\[({<«"“'*/|—–-]\\s*\\p{L}`,
  "iu",
);
const PLATFORM_MENTION_RE = new RegExp(`\\b(?:${PLATFORM_WORDS})\\b`, "i");
const HANDLE_SHAPE_RE = /[\p{L}\p{N}](?:_[\p{L}\p{N}]|#\d)|\/in\/\p{L}/u;

// Red social, dos puntos e identificador, con los signos que los rodeen.
const SOCIAL_LABEL_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${SOCIAL_NETWORKS}|whats\\sapp|ig|tg|wa|fb|x|linkedin|github|gitlab)(?![\\p{L}\\p{N}])[^\\p{L}\\p{N}:：﹕]{0,10}(?:(?:id|user|usuario|handle|nick|alias|personal|profesional|contacto|de\\s{1,3}contacto|business)(?![\\p{L}\\p{N}])[^\\p{L}\\p{N}:：﹕]{0,10}){0,2}[:：﹕][^\\p{L}\\p{N}]{0,20}[\\p{L}\\p{N}]`,
  "iu",
);

const CONTACT_CUE_RE =
  /\b(?:ll[aá]m[ae](?:me|nos)|ll[aá]menme|escr[ií]b[ae](?:me|nos)|cont[aá]ct[ae](?:me|nos)|cont[aá]ctenme|s[ií]gue(?:me|nos)|(?:call|contact|reach|text|follow|find|e-?mail|dm)\s+me|(?:mi|my)\s+(?:usuario|user(?:name)?|alias|handle|nick|n[uú]mero|tel[eé]fono|celular|m[oó]vil|correo|number|phone|e-?mail)|(?:usuario|username|alias|handle|nick)\s*:)/i;

const CONTACT_WORD_RE = new RegExp(
  `\\b(?:${ACCOUNT_WORDS}|github|gitlab|bitbucket|linkedin|behance|dribbble|medium|ig|tg|wa|fb|contacto|contactar|contact|escribe|correo|e-?mail|mail|perfil|profile|tel[eé]fono|tel|cel|celular|m[oó]vil|phone|mobile|dm)\\b`,
  "i",
);

// Etiqueta que queda colgando al separar el número: «…, tel.» o «… (cel.»
const DANGLING_PHONE_LABEL_RE = /[(,;:–—-]\s{0,5}(?:tel|cel)\.\s{0,5}$/i;

const EXPLICIT_CONTACT_LABEL_RE =
  /^\s*(?:correo(?:\s+electr[oó]nico)?|e-?mail|tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whatsapp|direcci[oó]n|domicilio|address|ubicaci[oó]n|location|residencia|linkedin|github|gitlab|web|sitio\s+web|portfolio|portafolio)\s*[:\-]/i;

// "Contact" / "Contacto" al inicio seguido de correo, enlace, teléfono o dirección
const LEADING_CONTACT_PREFIX_RE =
  /^\s*contact(?:o)?(?:\s*[:\-]|\s+(?=[^\s]*@|\+?\d|https?:\/\/|www\.|(?:github|linkedin|gitlab)\.|[a-z0-9-]+\.[a-z]{2,}\/))/i;

// Código postal explícito con 4 a 6 dígitos
const POSTAL_CODE_RE =
  /\b(?:c\.?\s{0,3}p\.?|c[oó]digo\s{1,3}postal|zip(?:\s{1,3}code)?)\s{0,5}[:#]?\s{0,5}\d{4,6}\b/i;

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

// Dígitos unidos por los separadores de un teléfono, también los de Unicode.
const DIGIT_RUN_RE =
  /\+?\(?\d(?:[\p{Zs}\t\u200B-\u200D\u2060\uFEFF().\-\u2010-\u2015\u2212]{0,5}\d)*/gu;
// Lo que tiene forma de otra cosa. Las miradas atrás evitan empezar a medias.
const DATE_RE =
  /(?<!\d)(?:(?:19|20)\d{2}([-. ])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])([-. ])(?:0?[1-9]|1[0-2])\2(?:19|20)\d{2}|(?:19|20)\d{2}[-.](?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])[-.](?:19|20)\d{2})(?!\d)/g;
const YEAR_SPAN_RE =
  /(?<!\d)(?:19|20)\d{2}(?: ?- ?(?:19|20)\d{2})+(?!\d)/g;
// IPv4 sin ceros a la izquierda en octetos de varias cifras («12.05.20.24» no es IP).
const IP_RE =
  /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?!\d|\.\d)/g;
const STANDALONE_IP_RE =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)$/;
const DOTTED_RE = /(?<![\d.])\d+(?:\.\d+){2,}(?![\d.])/g;
const THOUSANDS_RE = /(?<![\d.])\d{1,3}(?:\.\d{3})+(?!\d|\.\d)/g;
const VERSION_LEAD_RE = /(?:\bv|\bversi[oó]n|\bversion|\bver\.|\bbuild|\brelease) ?$/i;

// Agrupado en pares de cifras (ej. «12 05 20 24», «55-12-03-20-21», «55 12 03 2021»).
const PAIRED_PHONE_RE =
  /^\(?\d{2}\)?(?:[ .-]\d{2}){2,}(?:[ .-](?:\d{2}|\d{4}))?$/;

// Palabras de contacto junto a un número: lo marcan como teléfono aunque parezca fecha.
const PHONE_CONTACT_ACTION_LEAD_RE =
  /(?<![\p{L}\p{N}])(?:ll[aá]m[ae](?:me|nos)?|ll[aá]menme|escr[ií]b[ae](?:me|nos)|cont[aá]ct[ae](?:me|nos)|cont[aá]ctenme|m[aá]ndame|env[ií]ame|comun[ií]cate|(?:call|contact|reach|text|message|whatsapp|phone|dm)\s+(?:me|us))(?:\s+(?:al?|por|en|v[ií]a|via|at|on|by|to|con))?(?:\s+(?:el|mi|nuestro|my|our))?(?:\s+(?:n[uú]mero|tel[eé]fono|tel\.?|cel\.?|celular|m[oó]vil|whatsapp|whats\s+app|phone|mobile|number))?\s*[,:=\-–—.]?\s*$/iu;

const PHONE_CONTACT_LABEL_LEAD_RE =
  /(?<![\p{L}\p{N}])(?:tel(?:[eé]fono)?|cel(?:ular)?|m[oó]vil|phone|mobile|whats?app|whats\s+app|contacto|contact|(?:mi|my)\s+(?:n[uú]mero|number))\.?(?:\s+(?:de\s+contacto|personal|directo|laboral|m[oó]vil|celular|principal))?(?:\s+(?:es|is|al?))?\s*\)?\s*[:=\-–—.#]?\s*$/iu;

const PHONE_CONTACT_TRAIL_RE =
  /^\s*\(\s*(?:(?:solo|mi|my)\s+)?(?:tel(?:[eé]fono)?\.?|cel(?:ular)?\.?|m[oó]vil|phone|mobile|whats?app|whats\s+app|contacto)(?:(?:\s+|[/,-]\s*)(?:personal|directo|laboral|profesional|principal|oficina|trabajo|privado|m[oó]vil|celular|whats?app|tel(?:[eé]fono)?\.?|cel(?:ular)?\.?|contacto|de\s+contacto|work|direct|home)){0,2}\s*\)/iu;

const PHONE_ABBREV_END_RE = /\b(?:tel|cel)\.$/i;

function isPairedPhoneRun(rest: string): boolean {
  return PAIRED_PHONE_RE.test(rest) && !STANDALONE_IP_RE.test(rest);
}

export function hasPhoneContactContext(
  before: string,
  after: string,
  run: string,
): boolean {
  if (
    PHONE_CONTACT_ACTION_LEAD_RE.test(before) ||
    PHONE_CONTACT_TRAIL_RE.test(after)
  ) {
    return true;
  }
  if (!PHONE_CONTACT_LABEL_LEAD_RE.test(before)) {
    return false;
  }
  // «Integré WhatsApp (2021-2023)» o «Módulo de contacto (2021-2023)» sin «:» es periodo.
  const wrappedInParens = /^\([^)]+$/.test(run) && /^\)/.test(after);
  return !(wrappedInParens && !/[:=]\s*$/.test(before));
}

function normalizePhoneRun(run: string): string {
  return run
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\p{Zs}\t\u200B-\u200D\u2060\uFEFF]+/gu, " ");
}

function isPhoneRun(
  run: string,
  before: string,
  after: string,
  minDigits: number,
): boolean {
  let rest = normalizePhoneRun(run);
  // Con «+» delante, junto a una palabra de contacto o agrupado en pares no es fecha.
  if (
    !/^\(?\+/.test(rest) &&
    !hasPhoneContactContext(before, after, rest) &&
    !isPairedPhoneRun(rest)
  ) {
    if (VERSION_LEAD_RE.test(before)) {
      // Una versión lleva puntos: «v5512345678» sigue siendo un número.
      rest = rest.replace(/^\d+(?:\.\d+)+/, " ");
    }
    rest = rest
      .replace(DATE_RE, " ")
      .replace(YEAR_SPAN_RE, " ")
      .replace(IP_RE, " ")
      // Con puntos y un grupo de una cifra tras el primero: una versión.
      .replace(DOTTED_RE, (token) =>
        token.split(".").slice(1).some((group) => group.length === 1)
          ? " "
          : token,
      )
      .replace(THOUSANDS_RE, " ");
  }
  const digits = rest.replace(/\D/g, "").length;
  // Más de quince con separadores son varios números seguidos.
  return digits >= minDigits && (digits <= 15 || /\d\D+\d/.test(rest));
}

/** Posiciones de lo que parece un teléfono, esté donde esté. */
function findPhoneRuns(
  text: string,
  minDigits = 8,
): readonly (readonly [number, number])[] {
  // Las cifras de ancho completo cuentan igual.
  const normalized = text.normalize("NFKC");
  const source = normalized.length === text.length ? normalized : text;
  return [...source.matchAll(DIGIT_RUN_RE)]
    .filter((match) =>
      isPhoneRun(
        match[0],
        source.slice(Math.max(0, match.index - 48), match.index),
        source.slice(
          match.index + match[0].length,
          match.index + match[0].length + 40,
        ),
        minDigits,
      ),
    )
    .map((match) => [match.index, match.index + match[0].length] as const);
}

/** Un número partido por «. » o precedido por «Tel.» / «Cel.» sigue siendo una sola frase. */
function splitSentences(text: string): string[] {
  const phones = findPhoneRuns(text);
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/(?<=[.!?])\s+/g)) {
    if (phones.some(([from, to]) => match.index > from && match.index < to)) {
      continue;
    }
    const afterSpace = match.index + match[0].length;
    if (
      PHONE_ABBREV_END_RE.test(text.slice(start, match.index)) &&
      phones.some(([from]) => from >= afterSpace && from <= afterSpace + 4)
    ) {
      continue;
    }
    sentences.push(text.slice(start, match.index));
    start = afterSpace;
  }
  sentences.push(text.slice(start));
  return sentences.map((part) => part.trim()).filter((part) => part.length > 0);
}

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

  const withoutUrls = trimmed
    .replace(new RegExp(URL_RE.source, "gi"), " ")
    .replace(new RegExp(BARE_DOMAIN_PATH_RE.source, "gi"), " ");
  const normalized = withoutUrls.normalize("NFKC");
  const source =
    normalized.length === withoutUrls.length ? normalized : withoutUrls;
  for (const match of source.matchAll(DIGIT_RUN_RE)) {
    const run = match[0];
    const rest = normalizePhoneRun(run);
    const digits = rest.replace(/\D/g, "").length;
    if (digits < 8 || digits > 15) {
      continue;
    }
    const before = source.slice(Math.max(0, match.index - 48), match.index);
    const after = source.slice(
      match.index + run.length,
      match.index + run.length + 40,
    );
    if (
      hasPhoneContactContext(before, after, rest) ||
      isPairedPhoneRun(rest)
    ) {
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
    containsObviousAddress(trimmed) ||
    SOCIAL_LABEL_RE.test(trimmed)
  );
}

function hasContactCue(text: string): boolean {
  return (
    AT_SIGN_RE.test(text) ||
    HANDLE_RE.test(text) ||
    NAMED_HANDLE_RE.test(text) ||
    CONTACT_CUE_RE.test(text)
  );
}

/**
 * Líneas en las que no se intenta rescatar nada: una arroba que no es un correo
 * completo junto a una dirección web o una palabra de contacto, o un usuario
 * anunciado como tal.
 */
function isDoubtfulContactLine(line: string): boolean {
  const hasUrl = containsUrlOrSocialLink(line);
  const withoutEmails = line.replace(new RegExp(EMAIL_RE.source, "giu"), " ");
  if (
    AT_SIGN_RE.test(withoutEmails) &&
    (hasUrl ||
      CONTACT_WORD_RE.test(withoutEmails) ||
      CONTACT_CUE_RE.test(withoutEmails))
  ) {
    return true;
  }
  return (
    !hasUrl &&
    (CONTACT_CUE_RE.test(line) ? NAMED_HANDLE_RE : LABELED_HANDLE_RE).test(line)
  );
}

function hasContactSignal(text: string): boolean {
  return (
    containsEmail(text) ||
    containsPhoneNumber(text) ||
    hasContactCue(text) ||
    SOCIAL_MENTION_RE.test(text) ||
    SIGNED_ACCOUNT_RE.test(text) ||
    (PLATFORM_MENTION_RE.test(text) && HANDLE_SHAPE_RE.test(text)) ||
    findPhoneRuns(text.replace(YEAR_RANGE_RE, " "), 7).length > 0
  );
}

/** Las cifras de una dirección web van con la dirección, no son un teléfono. */
function hasPhoneRun(text: string): boolean {
  const withoutUrls = text
    .replace(new RegExp(URL_RE.source, "gi"), " ")
    .replace(new RegExp(BARE_DOMAIN_PATH_RE.source, "gi"), " ");
  return findPhoneRuns(withoutUrls).length > 0;
}

/**
 * Lo que el filtro retira. Es más estricto que `isContactInfoLine`: ante un
 * número largo prefiere omitir la frase y que la persona la recupere.
 */
function mustBeRemoved(text: string): boolean {
  return isContactInfoLine(text) || hasPhoneRun(text);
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
  if (isDoubtfulContactLine(trimmed)) {
    return { keptFragments: [], keptText: "", omittedFragments: [trimmed] };
  }
  if (!mustBeRemoved(trimmed)) {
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
    .replace(/\s{0,5}\(([^()]*)\)/g, (match, inner: string, offset: number) => {
      if (!mustBeRemoved(inner) && !hasContactCue(inner)) {
        return match;
      }
      // Si el paréntesis etiqueta un número que va justo delante («12.05.2024 (mi móvil)»),
      // se conserva unido para que la frase con ese teléfono salga completa.
      if (
        PHONE_CONTACT_TRAIL_RE.test(match) &&
        /\d\s*$/.test(trimmed.slice(0, offset))
      ) {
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
    keptFragments.push(
      fragment.replace(DANGLING_PHONE_LABEL_RE, "").trimEnd(),
    );
  };

  // 1. Separar por oraciones para conservar frases de experiencia junto a una frase con correo/teléfono
  const sentences = splitSentences(body);

  for (const sentence of sentences) {
    if (!mustBeRemoved(sentence)) {
      keep(sentence);
      continue;
    }

    // 2. Si la frase tiene separadores de cabecera (|, ·, •), separar por segmento literal
    if (/[|·•]/.test(sentence)) {
      const segments = sentence
        .split(/[|·•]/)
        .map((seg) => seg.trim())
        .filter((seg) => seg.length > 0);

      for (const seg of segments) {
        if (mustBeRemoved(seg)) {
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
          const cleanedUrl = urlCapture.replace(
            /(?<![.,;:)\]])[.,;:)\]]+$/,
            "",
          );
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
        .replace(/(?<!\s)\s+([.,;:!?])/g, "$1")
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
        !mustBeRemoved(normalizedUseful) &&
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
