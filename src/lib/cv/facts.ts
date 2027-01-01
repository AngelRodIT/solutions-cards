import { MAX_FACT_LENGTH } from "../practice/sample-case.ts";
import { stripContactFragments } from "./contact-filter.ts";
import { MAX_PROPOSED_FACTS } from "./limits.ts";
import type {
  ExtractedCvPage,
  FactProposalResult,
  GuidedQuestion,
  OmittedContactFragment,
  ProposedCvFact,
} from "./types.ts";
import { sanitizeDisplayFileName } from "./validation.ts";

export const GUIDED_QUESTIONS: readonly [
  GuidedQuestion,
  GuidedQuestion,
  GuidedQuestion,
] = [
  {
    number: 1,
    prompt: "¿A qué te dedicas hoy en TI y desde cuándo?",
    placeholder:
      "Ejemplo: trabajo como desarrolladora backend con Node.js desde 2022.",
    helper: "Una frase corta en español sobre tu rol o especialidad actual.",
  },
  {
    number: 2,
    prompt: "¿En qué proyecto reciente trabajaste y qué hiciste tú?",
    placeholder:
      "Ejemplo: migré el servicio de facturación a una API en Python.",
    helper: "Menciona tu acción concreta y las herramientas que usaste.",
  },
  {
    number: 3,
    prompt: "¿Qué problema técnico resolviste o qué resultado lograste?",
    placeholder:
      "Ejemplo: las consultas tardaban varios segundos y añadí índices en PostgreSQL.",
    helper: "Si fue un trabajo en equipo, indícalo; luego podrás aclararlo.",
  },
];

const BULLET_PREFIX_RE = /^(?:[•●◦▪▫▸▹►‣⁃\-–—*]|\d+[.)])\s+/;

const SECTION_HEADING_SET = new Set([
  "experiencia",
  "experiencia profesional",
  "experiencia laboral",
  "work experience",
  "experience",
  "professional experience",
  "proyectos",
  "proyectos recientes",
  "proyectos destacados",
  "projects",
  "recent projects",
  "habilidades",
  "habilidades tecnicas",
  "skills",
  "technical skills",
  "tecnologias",
  "educacion",
  "formacion",
  "formacion academica",
  "education",
  "perfil",
  "perfil profesional",
  "resumen",
  "resumen profesional",
  "summary",
  "profile",
  "about",
  "acerca de mi",
  "sobre mi",
  "contacto",
  "contact",
  "datos de contacto",
  "informacion personal",
  "idiomas",
  "languages",
  "certificaciones",
  "certifications",
  "logros",
  "achievements",
  "referencias",
  "references",
]);

const DATE_ONLY_LINE_RE =
  /^(?:(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?(?:19|20)\d{2}(?:\s*[-–—/a]\s*(?:(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+)?(?:(?:19|20)\d{2}|actualidad|presente|present|current))?$/i;

const PAGE_MARKER_RE =
  /^(?:p[aá]g(?:ina)?\.?\s*\d+(?:\s*(?:de|\/)\s*\d+)?|page\s*\d+(?:\s*(?:of|\/)\s*\d+)?)$/i;

const COLLABORATION_CUES: readonly RegExp[] = [
  // Español: verbos, formas nominales y pertenencia a equipo
  /\bparticipe\b/i,
  /\bparticipamos\b/i,
  /\bparticipacion\b/i,
  /\bcolabore\b/i,
  /\bcolaboramos\b/i,
  /\bcolaboracion\b/i,
  /\bapoye\b/i,
  /\bapoyamos\b/i,
  /\bapoyo\b/i,
  /\bayude\b/i,
  /\bayudamos\b/i,
  /\bcontribui\b/i,
  /\bcontribuimos\b/i,
  /\bcontribucion\b/i,
  /\bsoporte\s+(?:a|al|para)\b/i,
  /\basisti\b/i,
  /\bforme\s+parte\b/i,
  /\bcomo\s+parte\s+de(?:l)?\b/i,
  /\bmiembro\s+de(?:l)?\b/i,
  /\bjunto\s+(?:con|a)\b/i,
  /\ben\s+equipo\b/i,
  /\bcon\s+el\s+equipo\b/i,
  /^(?:el|mi|nuestro)\s+equipo\b/i,
  /\b(?:trabajamos|desarrollamos|migramos|redujimos|implementamos|creamos|disenamos|logramos|mejoramos|construimos)\b/i,
  // Inglés: verbos, formas nominales y pertenencia a equipo
  /\bparticipated\b/i,
  /\bparticipation\b/i,
  /\bcollaborated\b/i,
  /\bcollaboration\b/i,
  /\bcontributed\b/i,
  /\bcontribution\b/i,
  /\bhelped\b/i,
  /\bassisted\b/i,
  /\bsupported\b/i,
  /\bsupport\s+(?:for|to|of)\b/i,
  /\bmember\s+of\b/i,
  /\bteam\s+member\b/i,
  /\bworked\s+with\b/i,
  /\bpartnered\s+with\b/i,
  /\bco-?(?:authored|led|built|designed|developed)\b/i,
  /\bas\s+part\s+of\b/i,
  /\bpart\s+of\s+(?:a|the)\s+team\b/i,
  /\bwith\s+the\s+team\b/i,
  /\bteam\s+effort\b/i,
  /^(?:the|my|our)\s+team\b/i,
  /\bwe\s+(?:built|migrated|reduced|developed|implemented|created|designed|improved|launched|maintained)\b/i,
];

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeHeadingCandidate(line: string): string {
  return stripAccents(line)
    .toLowerCase()
    .replace(/[:\-–—•·|]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectCollaborationCue(text: string): string | undefined {
  const normalized = stripAccents(text);
  for (const pattern of COLLABORATION_CUES) {
    const match = normalized.match(pattern);
    if (match !== null) {
      return match[0];
    }
  }
  return undefined;
}

function splitLongFragmentLiterally(fragment: string): string[] {
  if (fragment.length <= MAX_FACT_LENGTH) {
    return [fragment];
  }

  const sentences = fragment
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const chunks: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= MAX_FACT_LENGTH) {
      chunks.push(sentence);
    } else {
      const cut = sentence.slice(0, MAX_FACT_LENGTH);
      const lastSpace = cut.lastIndexOf(" ");
      const safeChunk =
        lastSpace > MAX_FACT_LENGTH * 0.6
          ? cut.slice(0, lastSpace).trim()
          : cut.trim();
      if (safeChunk.length > 0) {
        chunks.push(safeChunk);
      }
    }
  }

  return chunks;
}

const ACTION_START_RE =
  /^(?:disen[eé]|automatice|automatic[eé]|migre|migr[eé]|cree|cre[eé]|construi|constru[ií]|implemente|implement[eé]|desarrolle|desarroll[eé]|lidere|lider[eé]|coordine|coordin[eé]|reduje|optimice|optimic[eé]|orqueste|orquest[eé]|documente|document[eé]|integre|integr[eé]|procese|proces[eé]|gestione|gestion[eé]|mantuve|dirigi|dirig[ií]|supervise|supervis[eé]|probe|prob[eé]|administre|administr[eé]|configure|configur[eé]|desplegue|desplegu[eé]|participe|particip[eé]|colabore|colabor[eé]|apoye|apoy[eé]|contribui|contribu[ií]|trabajo|trabaj[eé]|built|designed|automated|migrated|created|implemented|developed|led|reduced|optimized|managed|worked|contributed|helped|tested|maintained|deployed|configured)\b/i;

function looksLikeHeaderOnlyNameOrRole(
  line: string,
  lineIndexInFirstPage: number,
): boolean {
  if (lineIndexInFirstPage > 2) {
    return false;
  }
  const normalized = stripAccents(line).trim();
  if (ACTION_START_RE.test(normalized)) {
    return false;
  }
  const words = line.split(/\s+/).filter(Boolean);
  if (
    words.length <= 3 &&
    line.length <= 36 &&
    !/[.!?]/.test(line) &&
    !/\d/.test(line)
  ) {
    return true;
  }
  return false;
}

type CvFragmentClassification = "candidate" | "too_short" | "ignore";

function classifyCvFragment(
  fragment: string,
  pageNumber: number,
  lineIndexOnPage: number,
): CvFragmentClassification {
  if (!/[\p{L}\p{N}]/u.test(fragment)) {
    return "ignore";
  }
  if (SECTION_HEADING_SET.has(normalizeHeadingCandidate(fragment))) {
    return "ignore";
  }
  if (DATE_ONLY_LINE_RE.test(fragment) || PAGE_MARKER_RE.test(fragment)) {
    return "ignore";
  }
  if (
    pageNumber === 1 &&
    looksLikeHeaderOnlyNameOrRole(fragment, lineIndexOnPage)
  ) {
    return "ignore";
  }
  const wordCount = fragment.split(/\s+/).filter(Boolean).length;
  if (fragment.length < 18 || wordCount < 3) {
    return "too_short";
  }
  return "candidate";
}

/**
 * Propone hechos estrictamente desde fragmentos literales de cada página del CV
 * y reporta qué fragmentos se omitieron por parecer datos de contacto o por ser cortos.
 * No resume, no traduce, no inventa y no confirma ninguno automáticamente.
 */
export function proposeFactsFromCvPagesWithMeta(
  pages: readonly ExtractedCvPage[],
  fileName: string,
): FactProposalResult {
  const safeFile = sanitizeDisplayFileName(fileName);
  const seenFacts = new Set<string>();
  const seenContacts = new Set<string>();
  const seenShort = new Set<string>();
  const proposed: ProposedCvFact[] = [];
  const overflowFacts: ProposedCvFact[] = [];
  const omittedContacts: OmittedContactFragment[] = [];
  const omittedShortFragments: OmittedContactFragment[] = [];

  const recordOmittedShort = (
    text: string,
    pageNumber: number,
    sourceRef: string,
  ) => {
    const shortKey = `${pageNumber}:${stripAccents(text).toLowerCase()}`;
    if (!seenShort.has(shortKey)) {
      seenShort.add(shortKey);
      omittedShortFragments.push({
        text,
        sourceRef,
        sourcePage: pageNumber,
        reason: "too_short",
      });
    }
  };

  for (const page of pages) {
    const sourceRef = `${safeFile} · pág. ${page.pageNumber}`;
    const rawLines = page.text
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => line.length > 0);

    for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
      const rawLine = rawLines[lineIdx];
      if (rawLine === undefined) {
        continue;
      }

      const cleanedLine = rawLine.replace(BULLET_PREFIX_RE, "").trim();
      const stripped = stripContactFragments(cleanedLine);

      for (const omitted of stripped.omittedFragments) {
        const contactKey = `${page.pageNumber}:${stripAccents(omitted).toLowerCase()}`;
        if (!seenContacts.has(contactKey)) {
          seenContacts.add(contactKey);
          omittedContacts.push({
            text: omitted,
            sourceRef,
            sourcePage: page.pageNumber,
            reason: "contact",
          });
        }
      }

      for (const keptFragment of stripped.keptFragments) {
        const classification = classifyCvFragment(
          keptFragment,
          page.pageNumber,
          lineIdx,
        );
        if (classification === "ignore") {
          continue;
        }
        if (classification === "too_short") {
          recordOmittedShort(keptFragment, page.pageNumber, sourceRef);
          continue;
        }

        const literalChunks = splitLongFragmentLiterally(keptFragment);
        for (const chunk of literalChunks) {
          if (chunk.length < 18) {
            recordOmittedShort(chunk, page.pageNumber, sourceRef);
            continue;
          }
          const dedupeKey = stripAccents(chunk).toLowerCase();
          if (seenFacts.has(dedupeKey)) {
            continue;
          }
          seenFacts.add(dedupeKey);

          const collaborationCue = detectCollaborationCue(chunk);
          const totalIndex = proposed.length + overflowFacts.length + 1;
          const item: ProposedCvFact = {
            id: `cv-p${page.pageNumber}-${totalIndex}`,
            text: chunk,
            sourceRef,
            sourcePage: page.pageNumber,
            sourceExcerpt: chunk,
            ambiguous: collaborationCue !== undefined,
            collaborationCue,
          };

          if (proposed.length < MAX_PROPOSED_FACTS) {
            proposed.push(item);
          } else {
            overflowFacts.push(item);
          }
        }
      }
    }
  }

  return { facts: proposed, overflowFacts, omittedContacts, omittedShortFragments };
}

export function proposeFactsFromCvPages(
  pages: readonly ExtractedCvPage[],
  fileName: string,
): readonly ProposedCvFact[] {
  return proposeFactsFromCvPagesWithMeta(pages, fileName).facts;
}

/**
 * Convierte las respuestas literales en español de «Sin CV» en hechos propuestos pendientes,
 * retirando solo frases/segmentos de contacto y conservando cada parte restante literal.
 */
export function proposeFactsFromGuidedAnswersWithMeta(
  answers: readonly [string, string, string],
): FactProposalResult {
  const seenFacts = new Set<string>();
  const seenContacts = new Set<string>();
  const proposed: ProposedCvFact[] = [];
  const overflowFacts: ProposedCvFact[] = [];
  const omittedContacts: OmittedContactFragment[] = [];

  for (let i = 0; i < answers.length; i += 1) {
    const raw = answers[i] ?? "";
    const sourceRef = `Sin CV · pregunta ${i + 1}`;
    const lines = raw
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) =>
        line.replace(BULLET_PREFIX_RE, "").replace(/\s+/g, " ").trim(),
      )
      .filter((line) => line.length > 0);

    for (const line of lines) {
      const stripped = stripContactFragments(line);

      for (const omitted of stripped.omittedFragments) {
        const contactKey = `${i}:${stripAccents(omitted).toLowerCase()}`;
        if (!seenContacts.has(contactKey)) {
          seenContacts.add(contactKey);
          omittedContacts.push({
            text: omitted,
            sourceRef,
            reason: "contact",
          });
        }
      }

      for (const keptFragment of stripped.keptFragments) {
        const chunks = splitLongFragmentLiterally(keptFragment);
        for (const chunk of chunks) {
          const dedupeKey = stripAccents(chunk).toLowerCase();
          if (seenFacts.has(dedupeKey)) {
            continue;
          }
          seenFacts.add(dedupeKey);

          const collaborationCue = detectCollaborationCue(chunk);
          const totalIndex = proposed.length + overflowFacts.length + 1;
          const item: ProposedCvFact = {
            id: `guided-q${i + 1}-${totalIndex}`,
            text: chunk,
            sourceRef,
            sourceExcerpt: chunk,
            ambiguous: collaborationCue !== undefined,
            collaborationCue,
          };

          if (proposed.length < MAX_PROPOSED_FACTS) {
            proposed.push(item);
          } else {
            overflowFacts.push(item);
          }
        }
      }
    }
  }

  return {
    facts: proposed,
    overflowFacts,
    omittedContacts,
    omittedShortFragments: [],
  };
}

export function proposeFactsFromGuidedAnswers(
  answers: readonly [string, string, string],
): readonly ProposedCvFact[] {
  return proposeFactsFromGuidedAnswersWithMeta(answers).facts;
}
