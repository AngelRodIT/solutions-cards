import { isContactInfoLine } from "./contact-filter.ts";
import type { PdfTextItem } from "./types.ts";

interface PositionedItem {
  readonly str: string;
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
  readonly height: number;
}

interface VisualLine {
  readonly y: number;
  readonly x0: number;
  readonly x1: number;
  readonly textStartX: number;
  readonly height: number;
  readonly text: string;
  readonly startsWithBullet: boolean;
}

const STANDALONE_BULLET_GLYPH_RE = /^[•●◦▪▫▸▹►‣⁃\-–—*]$/;
const BULLET_START_RE = /^([•●◦▪▫▸▹►‣⁃\-–—*]|\d+[.)])\s+/;
const TERMINAL_PUNCT_RE = /[.!?:;…]$/;
const CONTINUATION_END_WORD_RE =
  /\b(de|del|la|el|los|las|un|una|en|con|para|por|y|e|o|u|a|al|que|como|sobre|desde|hasta|entre|sin|hacia|segun|según|the|a|an|of|to|for|with|in|on|at|by|from|and|or|as|into|across|using)$/i;

const HEADING_KEYWORD_SET = new Set([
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
  "contacto",
  "contact",
  "datos de contacto",
  "idiomas",
  "languages",
  "certificaciones",
  "certifications",
  "logros",
  "achievements",
]);

const ROLE_OR_DATE_HEADER_RE =
  /(?:\s[|·•–—]\s|\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|actualidad|presente|present|current)\b)/i;

const URL_OR_IDENTIFIER_TOKEN_RE =
  /(?:https?:\/\/|www\.|\/|@|\.(?:com|org|net|io|dev|es|mx|co|edu|gov|invalid)\b)/i;

const BROKEN_EMAIL_TAIL_RE = /^[a-z0-9.-]+\.[a-z]{2,10}$/i;

function normalizeHeadingKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[:\-–—•·|]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeItems(items: readonly PdfTextItem[]): PositionedItem[] {
  const result: PositionedItem[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || item.str.trim().length === 0) {
      continue;
    }
    const height =
      Number.isFinite(item.height) && item.height > 0 ? item.height : 11;
    const width =
      Number.isFinite(item.width) && item.width > 0
        ? item.width
        : Math.max(item.str.length * height * 0.45, 2);
    const x0 = Number.isFinite(item.x) ? item.x : 0;
    const y = Number.isFinite(item.y) ? item.y : 0;
    result.push({
      str: item.str,
      x0,
      x1: x0 + width,
      y,
      height,
    });
  }
  return result;
}

function median(values: readonly number[], fallback: number): number {
  if (values.length === 0) {
    return fallback;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? fallback;
}

function groupIntoVisualLines(items: readonly PositionedItem[]): VisualLine[] {
  if (items.length === 0) {
    return [];
  }

  const medianHeight = median(
    items.map((item) => item.height),
    11,
  );
  const yTolerance = Math.max(3.5, medianHeight * 0.45);

  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) {
      return b.y - a.y;
    }
    return a.x0 - b.x0;
  });

  const rows: PositionedItem[][] = [];
  for (const item of sorted) {
    const lastRow = rows.at(-1);
    if (lastRow !== undefined) {
      const rowY = lastRow[0]?.y ?? item.y;
      if (Math.abs(rowY - item.y) <= yTolerance) {
        lastRow.push(item);
        continue;
      }
    }
    rows.push([item]);
  }

  const lines: VisualLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x0 - b.x0);
    let text = "";
    let prev: PositionedItem | null = null;
    let x0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let ySum = 0;
    let maxH = 0;

    for (const part of row) {
      x0 = Math.min(x0, part.x0);
      x1 = Math.max(x1, part.x1);
      ySum += part.y;
      maxH = Math.max(maxH, part.height);

      const piece = part.str;
      if (prev === null) {
        text = piece;
      } else {
        const gap = part.x0 - prev.x1;
        const spaceThreshold = Math.max(
          1.5,
          Math.min(prev.height, part.height) * 0.16,
        );
        const alreadySpaced = text.endsWith(" ") || piece.startsWith(" ");
        if (!alreadySpaced && gap > spaceThreshold) {
          text += " " + piece;
        } else {
          text += piece;
        }
      }
      prev = part;
    }

    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned.length > 0) {
      const firstItem = row[0];
      const secondItem = row[1];
      const startsWithBullet = BULLET_START_RE.test(cleaned);
      const textStartX =
        startsWithBullet &&
        firstItem !== undefined &&
        secondItem !== undefined &&
        STANDALONE_BULLET_GLYPH_RE.test(firstItem.str.trim())
          ? secondItem.x0
          : x0;

      lines.push({
        y: ySum / row.length,
        x0,
        x1,
        textStartX,
        height: maxH,
        text: cleaned,
        startsWithBullet,
      });
    }
  }

  return lines;
}

function isStandaloneHeadingOrRole(
  line: VisualLine,
  bodyHeight: number,
  columnLeft: number,
  columnRight: number,
): boolean {
  if (line.startsWithBullet) {
    return false;
  }
  if (HEADING_KEYWORD_SET.has(normalizeHeadingKey(line.text))) {
    return true;
  }
  if (line.height > bodyHeight * 1.15) {
    return true;
  }
  if (ROLE_OR_DATE_HEADER_RE.test(line.text) && !TERMINAL_PUNCT_RE.test(line.text)) {
    return true;
  }
  const columnWidth = Math.max(columnRight - columnLeft, 120);
  const words = line.text.split(/\s+/).filter(Boolean);
  const isShortHeader =
    words.length <= 5 &&
    line.text.length <= 44 &&
    line.x1 < columnRight - columnWidth * 0.28 &&
    !/[.,;!?]$/.test(line.text) &&
    !CONTINUATION_END_WORD_RE.test(line.text);
  return isShortHeader;
}

function hasUnclosedLineEnding(text: string): boolean {
  const trimmed = text.trimEnd();
  if (trimmed.length === 0) {
    return false;
  }

  // Paréntesis o corchetes sin cerrar (ej. "Ingeniera de plataforma (2021 –")
  let parenDepth = 0;
  let bracketDepth = 0;
  for (const ch of trimmed) {
    if (ch === "(") parenDepth += 1;
    else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]" && bracketDepth > 0) bracketDepth -= 1;
  }
  if (parenDepth > 0 || bracketDepth > 0) {
    return true;
  }

  // Guion o semirraya final que indica rango o frase abierta (ej. "2021 –" o "2021 -")
  return /(?:\s[-–—]|[\p{L}\d][–—])$/u.test(trimmed);
}

function isKnownSectionHeading(text: string): boolean {
  return HEADING_KEYWORD_SET.has(normalizeHeadingKey(text));
}

function isBrokenEmailContinuation(currentText: string, nextText: string): boolean {
  const lastToken = currentText.split(/\s+/).at(-1) ?? "";
  return (
    lastToken.includes("@") &&
    !lastToken.includes(".", lastToken.indexOf("@")) &&
    BROKEN_EMAIL_TAIL_RE.test(nextText.trim())
  );
}

function isBrokenUrlContinuation(currentText: string, nextText: string): boolean {
  const lastToken = currentText.split(/\s+/).at(-1) ?? "";
  const nextTrimmed = nextText.trim();
  return (
    URL_OR_IDENTIFIER_TOKEN_RE.test(lastToken) &&
    /[/-]$/.test(lastToken) &&
    /^[a-z0-9._~/?#=&%-]+$/i.test(nextTrimmed)
  );
}

function joinLineTexts(currentText: string, nextText: string): string {
  if (
    isBrokenEmailContinuation(currentText, nextText) ||
    isBrokenUrlContinuation(currentText, nextText)
  ) {
    return currentText + nextText;
  }

  if (/[\p{L}\d]-$/u.test(currentText)) {
    const lastToken = currentText.split(/\s+/).at(-1) ?? "";
    // Conservar el guion en URLs, rutas, correos o dominios (ej. github.com/omar- + ejemplo)
    if (URL_OR_IDENTIFIER_TOKEN_RE.test(lastToken)) {
      return currentText + nextText;
    }
    if (/^[\p{Ll}]/u.test(nextText)) {
      return currentText.slice(0, -1) + nextText;
    }
  }

  return `${currentText} ${nextText}`;
}

function mergeWrappedLines(lines: readonly VisualLine[]): string[] {
  if (lines.length === 0) {
    return [];
  }

  const bodyHeight = median(
    lines.map((line) => line.height),
    11,
  );
  const columnLeft = Math.min(...lines.map((line) => line.x0));
  const columnRight = Math.max(...lines.map((line) => line.x1));
  const columnWidth = Math.max(columnRight - columnLeft, 120);

  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1];
    const curr = lines[i];
    if (prev !== undefined && curr !== undefined) {
      const gap = prev.y - curr.y;
      if (gap > 2 && gap < 45) {
        gaps.push(gap);
      }
    }
  }
  const typicalStep = median(gaps, Math.max(bodyHeight * 1.35, 14));

  const paragraphs: string[] = [];
  const firstLine = lines[0];
  if (firstLine === undefined) {
    return [];
  }

  let currentText = firstLine.text;
  let prevLine = firstLine;
  let inBullet = firstLine.startsWithBullet;
  let bulletTextX = firstLine.textStartX;
  let bulletBaseX = firstLine.x0;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) {
      continue;
    }

    const verticalGap = prevLine.y - line.y;
    const isCloseVertically =
      verticalGap <= Math.max(typicalStep * 1.48, prevLine.height * 1.95);

    const brokenContactTokenWrap =
      isCloseVertically &&
      (isBrokenEmailContinuation(currentText, line.text) ||
        isBrokenUrlContinuation(currentText, line.text));

    if (brokenContactTokenWrap) {
      currentText = joinLineTexts(currentText, line.text);
      prevLine = line;
      continue;
    }

    const prevIsHeading = isStandaloneHeadingOrRole(
      prevLine,
      bodyHeight,
      columnLeft,
      columnRight,
    );
    const nextIsHeading = isStandaloneHeadingOrRole(
      line,
      bodyHeight,
      columnLeft,
      columnRight,
    );
    const prevIsContact = isContactInfoLine(prevLine.text);
    const nextIsContact = isContactInfoLine(line.text);
    const prevEndsTerminal = TERMINAL_PUNCT_RE.test(currentText);
    const prevEndsHyphen = /[\p{L}\d]-$/u.test(currentText);
    const nextStartsLower = /^[\p{Ll}]/u.test(line.text);
    const prevEndsConnector =
      CONTINUATION_END_WORD_RE.test(currentText) || currentText.endsWith(",");
    const prevHasMultipleWords = currentText.split(/\s+/).length >= 4;
    const prevReachedMargin =
      prevLine.x1 >= columnRight - Math.max(68, columnWidth * 0.24);

    let shouldJoin = false;

    if (
      isCloseVertically &&
      !line.startsWithBullet &&
      !prevIsContact &&
      !nextIsContact
    ) {
      if (hasUnclosedLineEnding(currentText) && !isKnownSectionHeading(line.text)) {
        // La línea anterior quedó sintácticamente abierta (paréntesis sin cerrar o guion/rango final)
        shouldJoin = true;
      } else if (!nextIsHeading) {
        if (inBullet) {
          const alignedWithBullet =
            Math.abs(line.x0 - bulletTextX) <= 18 ||
            Math.abs(line.x0 - bulletBaseX) <= 18;

          if (!prevEndsTerminal) {
            shouldJoin =
              alignedWithBullet ||
              prevReachedMargin ||
              nextStartsLower ||
              prevEndsConnector ||
              prevEndsHyphen;
          } else if (
            prevReachedMargin &&
            Math.abs(line.x0 - bulletTextX) <= 12
          ) {
            // Segunda oración dentro de la misma viñeta con sangría francesa consistente
            shouldJoin = true;
          }
        } else if (!prevIsHeading && !prevEndsTerminal) {
          const alignedWithParagraph = Math.abs(line.x0 - prevLine.x0) <= 18;
          shouldJoin =
            prevEndsHyphen ||
            nextStartsLower ||
            (prevEndsConnector && prevHasMultipleWords) ||
            (prevReachedMargin && prevHasMultipleWords && alignedWithParagraph);
        }
      }
    }

    if (shouldJoin) {
      currentText = joinLineTexts(currentText, line.text);
    } else {
      paragraphs.push(currentText);
      currentText = line.text;
      inBullet = line.startsWithBullet;
      bulletTextX = line.textStartX;
      bulletBaseX = line.x0;
    }

    prevLine = line;
  }

  if (currentText.length > 0) {
    paragraphs.push(currentText);
  }

  return paragraphs;
}

interface GutterDetection {
  readonly splitX: number;
  readonly gapWidth: number;
}

function detectColumnGutter(
  items: readonly PositionedItem[],
  pageWidth: number,
): GutterDetection | null {
  if (items.length < 6) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    minX = Math.min(minX, item.x0);
    maxX = Math.max(maxX, item.x1);
  }

  const contentSpan = maxX - minX;
  const effectiveSpan = Math.max(contentSpan, pageWidth * 0.6);
  if (effectiveSpan < 200) {
    return null;
  }

  const bodyCandidates = items.filter(
    (item) => item.x1 - item.x0 <= effectiveSpan * 0.62,
  );
  if (bodyCandidates.length < 6) {
    return null;
  }

  const searchMin = minX + contentSpan * 0.22;
  const searchMax = minX + contentSpan * 0.78;

  const intervals = bodyCandidates
    .map((item) => ({ x0: item.x0, x1: item.x1, y: item.y }))
    .sort((a, b) => a.x0 - b.x0);

  const merged: { x0: number; x1: number }[] = [];
  for (const iv of intervals) {
    const last = merged.at(-1);
    if (last !== undefined && iv.x0 <= last.x1 + 2) {
      last.x1 = Math.max(last.x1, iv.x1);
    } else {
      merged.push({ x0: iv.x0, x1: iv.x1 });
    }
  }

  const bestHolder: {
    value: { splitX: number; gapWidth: number; score: number } | null;
  } = { value: null };

  const evaluateCandidate = (splitX: number, gapWidth: number) => {
    if (splitX < searchMin || splitX > searchMax || gapWidth < 10) {
      return;
    }

    const leftItems = bodyCandidates.filter((item) => item.x1 <= splitX + 2);
    const rightItems = bodyCandidates.filter((item) => item.x0 >= splitX - 2);
    const crossingItems = bodyCandidates.filter(
      (item) => item.x0 < splitX - 2 && item.x1 > splitX + 2,
    );

    if (leftItems.length < 2 || rightItems.length < 2) {
      return;
    }

    if (
      crossingItems.length > Math.max(2, Math.floor(bodyCandidates.length * 0.2))
    ) {
      return;
    }

    const leftLines = groupIntoVisualLines(leftItems);
    const rightLines = groupIntoVisualLines(rightItems);
    if (leftLines.length < 2 || rightLines.length < 2) {
      return;
    }

    const leftMinY = Math.min(...leftLines.map((l) => l.y));
    const leftMaxY = Math.max(...leftLines.map((l) => l.y));
    const rightMinY = Math.min(...rightLines.map((l) => l.y));
    const rightMaxY = Math.max(...rightLines.map((l) => l.y));
    const overlap =
      Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);

    if (overlap < 12) {
      return;
    }

    const score =
      gapWidth * 2 + overlap + Math.min(leftLines.length, rightLines.length) * 15;
    if (bestHolder.value === null || score > bestHolder.value.score) {
      bestHolder.value = { splitX, gapWidth, score };
    }
  };

  for (let i = 1; i < merged.length; i += 1) {
    const prev = merged[i - 1];
    const curr = merged[i];
    if (prev !== undefined && curr !== undefined) {
      const gapWidth = curr.x0 - prev.x1;
      const splitX = (prev.x1 + curr.x0) / 2;
      evaluateCandidate(splitX, gapWidth);
    }
  }

  if (bestHolder.value === null) {
    const step = 6;
    for (let x = Math.round(searchMin); x <= Math.round(searchMax); x += step) {
      const leftMax = bodyCandidates
        .filter((item) => item.x1 <= x)
        .reduce((acc, item) => Math.max(acc, item.x1), Number.NEGATIVE_INFINITY);
      const rightMin = bodyCandidates
        .filter((item) => item.x0 >= x)
        .reduce((acc, item) => Math.min(acc, item.x0), Number.POSITIVE_INFINITY);
      if (Number.isFinite(leftMax) && Number.isFinite(rightMin)) {
        const gapWidth = rightMin - leftMax;
        if (gapWidth >= 12) {
          evaluateCandidate((leftMax + rightMin) / 2, gapWidth);
        }
      }
    }
  }

  if (bestHolder.value === null) {
    return null;
  }

  return {
    splitX: bestHolder.value.splitX,
    gapWidth: bestHolder.value.gapWidth,
  };
}

export interface PageReadingOrderResult {
  readonly text: string;
  readonly columnsDetected: 1 | 2;
}

/**
 * Reconstruye el orden de lectura natural de una página PDF (una o dos columnas)
 * a partir de las coordenadas de cada fragmento de texto.
 */
export function reconstructPageReadingOrder(
  rawItems: readonly PdfTextItem[],
  pageWidth: number,
): PageReadingOrderResult {
  const items = normalizeItems(rawItems);
  if (items.length === 0) {
    return { text: "", columnsDetected: 1 };
  }

  const gutter = detectColumnGutter(items, pageWidth);
  if (gutter === null) {
    const lines = groupIntoVisualLines(items);
    return {
      text: mergeWrappedLines(lines).join("\n"),
      columnsDetected: 1,
    };
  }

  const splitX = gutter.splitX;
  const fullWidthItems = items.filter(
    (item) => item.x0 < splitX - 2 && item.x1 > splitX + 2,
  );
  const columnItems = items.filter(
    (item) => !(item.x0 < splitX - 2 && item.x1 > splitX + 2),
  );

  const fullWidthLines = groupIntoVisualLines(fullWidthItems);
  const sortedDelimiters = [...fullWidthLines].sort((a, b) => b.y - a.y);
  const outputBlocks: string[] = [];

  const emitColumnBand = (bandItems: readonly PositionedItem[]) => {
    if (bandItems.length === 0) {
      return;
    }
    // Partición exacta por punto medio: ningún elemento se pierde ni se duplica
    const left: PositionedItem[] = [];
    const right: PositionedItem[] = [];
    for (const item of bandItems) {
      const midX = (item.x0 + item.x1) / 2;
      if (midX <= splitX) {
        left.push(item);
      } else {
        right.push(item);
      }
    }

    const leftParagraphs = mergeWrappedLines(groupIntoVisualLines(left));
    const rightParagraphs = mergeWrappedLines(groupIntoVisualLines(right));

    if (leftParagraphs.length > 0) {
      outputBlocks.push(leftParagraphs.join("\n"));
    }
    if (rightParagraphs.length > 0) {
      outputBlocks.push(rightParagraphs.join("\n"));
    }
  };

  // Partición vertical contigua sin huecos: cada elemento de columna cae en exactamente una banda
  const bandBuckets: PositionedItem[][] = Array.from(
    { length: sortedDelimiters.length + 1 },
    () => [],
  );
  for (const item of columnItems) {
    let bucketIndex = sortedDelimiters.length;
    for (let i = 0; i < sortedDelimiters.length; i += 1) {
      const delimiter = sortedDelimiters[i];
      if (delimiter !== undefined && item.y > delimiter.y) {
        bucketIndex = i;
        break;
      }
    }
    bandBuckets[bucketIndex]?.push(item);
  }

  for (let i = 0; i < sortedDelimiters.length; i += 1) {
    emitColumnBand(bandBuckets[i] ?? []);
    const delimiter = sortedDelimiters[i];
    if (delimiter !== undefined) {
      outputBlocks.push(delimiter.text);
    }
  }

  emitColumnBand(bandBuckets[sortedDelimiters.length] ?? []);

  return {
    text: outputBlocks.filter((block) => block.trim().length > 0).join("\n"),
    columnsDetected: 2,
  };
}
