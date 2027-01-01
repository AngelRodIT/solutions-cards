import { MAX_FACT_LENGTH } from "../practice/sample-case.ts";
import { isContactInfoLine } from "./contact-filter.ts";
import { MAX_PROPOSED_FACTS } from "./limits.ts";
import type {
  ExtractedCvPage,
  GuidedQuestion,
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

const PAGE_MARKER_RE = /^(?:p[aá]g(?:ina)?\.?\s*\d+(?:\s*(?:de|\/)\s*\d+)?|page\s*\d+(?:\s*(?:of|\/)\s*\d+)?)$/i;

const COLLABORATION_CUES: readonly RegExp[] = [
  /\bparticipe\b/i,
  /\bparticipamos\b/i,
  /\bcolabore\b/i,
  /\bcolaboramos\b/i,
  /\bapoye\b/i,
  /\bapoyamos\b/i,
  /\bayude\b/i,
  /\bayudamos\b/i,
  /\bcontribui\b/i,
  /\bcontribuimos\b/i,
  /\basisti\b/i,
  /\bforme\s+parte\b/i,
  /\bjunto\s+(?:con|a)\b/i,
  /\ben\s+equipo\b/i,
  /\bcon\s+el\s+equipo\b/i,
  /\bcomo\s+parte\s+del\s+equipo\b/i,
  /\b(?:trabajamos|desarrollamos|migramos|redujimos|implementamos|creamos|disenamos|logramos|mejoramos|construimos)\b/i,
  /\bparticipated\b/i,
  /\bcollaborated\b/i,
  /\bcontributed\b/i,
  /\bhelped\b/i,
  /\bassisted\b/i,
  /\bsupported\b/i,
  /\bworked\s+with\b/i,
  /\bpartnered\s+with\b/i,
  /\bco-?(?:authored|led|built|designed|developed)\b/i,
  /\bas\s+part\s+of\s+(?:a|the)\s+team\b/i,
  /\bwith\s+the\s+team\b/i,
  /\bteam\s+effort\b/i,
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
      // Truncate cleanly at word boundary without inventing text
      const cut = sentence.slice(0, MAX_FACT_LENGTH);
      const lastSpace = cut.lastIndexOf(" ");
      const safeChunk =
        lastSpace > MAX_FACT_LENGTH * 0.6 ? cut.slice(0, lastSpace).trim() : cut.trim();
      if (safeChunk.length > 0) {
        chunks.push(safeChunk);
      }
    }
  }

  return chunks;
}

function looksLikeHeaderOnlyNameOrRole(line: string, lineIndexInFirstPage: number): boolean {
  if (lineIndexInFirstPage > 2) {
    return false;
  }
  const words = line.split(/\s+/);
  // Short 2-4 word title/name line without sentence punctuation or numbers (e.g. "Mateo Salgado", "Desarrollador Full Stack")
  if (
    words.length <= 4 &&
    line.length <= 42 &&
    !/[.!?]/.test(line) &&
    !/\d/.test(line)
  ) {
    return true;
  }
  return false;
}

function isCandidateFactFragment(
  fragment: string,
  pageNumber: number,
  lineIndexOnPage: number,
): boolean {
  if (fragment.length < 18) {
    return false;
  }
  const wordCount = fragment.split(/\s+/).filter(Boolean).length;
  if (wordCount < 3) {
    return false;
  }
  if (isContactInfoLine(fragment)) {
    return false;
  }
  if (SECTION_HEADING_SET.has(normalizeHeadingCandidate(fragment))) {
    return false;
  }
  if (DATE_ONLY_LINE_RE.test(fragment) || PAGE_MARKER_RE.test(fragment)) {
    return false;
  }
  if (pageNumber === 1 && looksLikeHeaderOnlyNameOrRole(fragment, lineIndexOnPage)) {
    return false;
  }
  return true;
}

/**
 * Propone hechos estrictamente desde fragmentos literales de cada página del CV.
 * No resume, no traduce, no inventa y no confirma ninguno automáticamente.
 */
export function proposeFactsFromCvPages(
  pages: readonly ExtractedCvPage[],
  fileName: string,
): readonly ProposedCvFact[] {
  const safeFile = sanitizeDisplayFileName(fileName);
  const seen = new Set<string>();
  const proposed: ProposedCvFact[] = [];

  for (const page of pages) {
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
      if (!isCandidateFactFragment(cleanedLine, page.pageNumber, lineIdx)) {
        continue;
      }

      const literalChunks = splitLongFragmentLiterally(cleanedLine);
      for (const chunk of literalChunks) {
        if (chunk.length < 18 || isContactInfoLine(chunk)) {
          continue;
        }
        const dedupeKey = stripAccents(chunk).toLowerCase();
        if (seen.has(dedupeKey)) {
          continue;
        }
        seen.add(dedupeKey);

        const collaborationCue = detectCollaborationCue(chunk);
        proposed.push({
          id: `cv-p${page.pageNumber}-${proposed.length + 1}`,
          text: chunk,
          sourceRef: `${safeFile} · pág. ${page.pageNumber}`,
          sourcePage: page.pageNumber,
          sourceExcerpt: chunk,
          ambiguous: collaborationCue !== undefined,
          collaborationCue,
        });

        if (proposed.length >= MAX_PROPOSED_FACTS) {
          return proposed;
        }
      }
    }
  }

  return proposed;
}

/**
 * Convierte las respuestas literales en español de «Sin CV» en hechos propuestos pendientes
 * que la persona deberá confirmar antes de practicar.
 */
export function proposeFactsFromGuidedAnswers(
  answers: readonly [string, string, string],
): readonly ProposedCvFact[] {
  const seen = new Set<string>();
  const proposed: ProposedCvFact[] = [];

  for (let i = 0; i < answers.length; i += 1) {
    const raw = answers[i] ?? "";
    const lines = raw
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(BULLET_PREFIX_RE, "").replace(/\s+/g, " ").trim())
      .filter((line) => line.length > 0);

    for (const line of lines) {
      if (isContactInfoLine(line)) {
        continue;
      }
      const chunks = splitLongFragmentLiterally(line);
      for (const chunk of chunks) {
        const dedupeKey = stripAccents(chunk).toLowerCase();
        if (seen.has(dedupeKey)) {
          continue;
        }
        seen.add(dedupeKey);

        const collaborationCue = detectCollaborationCue(chunk);
        proposed.push({
          id: `guided-q${i + 1}-${proposed.length + 1}`,
          text: chunk,
          sourceRef: `Sin CV · pregunta ${i + 1}`,
          sourceExcerpt: chunk,
          ambiguous: collaborationCue !== undefined,
          collaborationCue,
        });
      }
    }
  }

  return proposed;
}
