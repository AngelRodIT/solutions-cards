import {
  MAX_CV_FILE_SIZE_BYTES,
  MAX_CV_PAGES,
  MAX_TARGET_ROLE_DISPLAY_LENGTH,
  MAX_VACANCY_LENGTH,
  MIN_EXTRACTABLE_TEXT_CHARS,
  PDF_MAGIC_SEARCH_BYTES,
} from "./limits.ts";
import type { ExtractedCvPage } from "./types.ts";

// ASCII bytes for "%PDF-"
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

/**
 * Comprueba la firma binaria real (%PDF-<digito>) en los primeros bytes del archivo.
 * No confía en la extensión ni en el tipo MIME declarado por el navegador.
 */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_SIGNATURE.length + 1) {
    return false;
  }

  const limit = Math.min(bytes.byteLength, PDF_MAGIC_SEARCH_BYTES);
  const maxStart = limit - PDF_SIGNATURE.length - 1;

  for (let i = 0; i <= maxStart; i += 1) {
    let matches = true;
    for (let j = 0; j < PDF_SIGNATURE.length; j += 1) {
      if (bytes[i + j] !== PDF_SIGNATURE[j]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      const versionByte = bytes[i + PDF_SIGNATURE.length];
      // Version major digit '1'..'9' (0x31..0x39)
      if (versionByte !== undefined && versionByte >= 0x31 && versionByte <= 0x39) {
        return true;
      }
    }
  }

  return false;
}

export function isWithinCvFileSizeLimit(sizeBytes: number): boolean {
  return (
    Number.isFinite(sizeBytes) &&
    sizeBytes > 0 &&
    sizeBytes <= MAX_CV_FILE_SIZE_BYTES
  );
}

export function isWithinCvPageLimit(pageCount: number): boolean {
  return Number.isInteger(pageCount) && pageCount >= 1 && pageCount <= MAX_CV_PAGES;
}

export function countMeaningfulChars(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]/gu);
  return matches === null ? 0 : matches.length;
}

export function hasExtractableText(pages: readonly ExtractedCvPage[]): boolean {
  let total = 0;
  for (const page of pages) {
    total += countMeaningfulChars(page.text);
    if (total >= MIN_EXTRACTABLE_TEXT_CHARS) {
      return true;
    }
  }
  return false;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 180);
  return cleaned.length > 0 ? cleaned : "CV.pdf";
}

export function normalizeVacancyText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").slice(0, MAX_VACANCY_LENGTH);
}

/**
 * Obtiene una etiqueta corta y segura para mostrar el puesto en encabezados,
 * conservando aparte la vacante completa pegada por la persona.
 */
export function deriveTargetRoleLabel(vacancyText: string): string {
  const normalized = normalizeVacancyText(vacancyText);
  const firstLine = normalized
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .find((line) => line.length > 0);

  if (firstLine === undefined) {
    return "";
  }

  if (firstLine.length <= MAX_TARGET_ROLE_DISPLAY_LENGTH) {
    return firstLine;
  }

  const sliced = firstLine.slice(0, MAX_TARGET_ROLE_DISPLAY_LENGTH - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut =
    lastSpace > MAX_TARGET_ROLE_DISPLAY_LENGTH * 0.6
      ? sliced.slice(0, lastSpace)
      : sliced;
  return `${cut.trimEnd()}…`;
}
