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
  readonly height: number;
  readonly text: string;
}

const BULLET_START_RE = /^([•●◦▪▫▸▹►‣⁃\-–—*]|\d+[.)])\s+/;
const TERMINAL_PUNCT_RE = /[.!?:;…]$/;
const CONTINUATION_END_WORD_RE =
  /\b(de|del|la|el|los|las|un|una|en|con|para|por|y|e|o|u|a|al|que|como|sobre|desde|hasta|entre|sin|hacia|segun|según|the|a|an|of|to|for|with|in|on|at|by|from|and|or|as|into|across|using)$/i;

function normalizeItems(items: readonly PdfTextItem[]): PositionedItem[] {
  const result: PositionedItem[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || item.str.trim().length === 0) {
      continue;
    }
    const height = Number.isFinite(item.height) && item.height > 0 ? item.height : 11;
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

  // Top of page has larger Y in PDF coordinates; sort top-to-bottom, then left-to-right.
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
        const spaceThreshold = Math.max(1.5, Math.min(prev.height, part.height) * 0.16);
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
      lines.push({
        y: ySum / row.length,
        x0,
        x1,
        height: maxH,
        text: cleaned,
      });
    }
  }

  return lines;
}

function mergeWrappedLines(lines: readonly VisualLine[]): string[] {
  if (lines.length === 0) {
    return [];
  }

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
  const typicalStep = median(gaps, 15);

  const paragraphs: string[] = [];
  let currentText = lines[0]?.text ?? "";
  let prevLine = lines[0];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined || prevLine === undefined) {
      continue;
    }

    const verticalGap = prevLine.y - line.y;
    const isCloseVertically = verticalGap <= Math.max(typicalStep * 1.45, prevLine.height * 1.9);
    const nextStartsBullet = BULLET_START_RE.test(line.text);
    const prevEndsTerminal = TERMINAL_PUNCT_RE.test(currentText);
    const prevEndsHyphen = /[\p{L}]-$/u.test(currentText);
    const nextStartsLower = /^[\p{Ll}]/u.test(line.text);
    const prevEndsConnector =
      CONTINUATION_END_WORD_RE.test(currentText) || currentText.endsWith(",");
    const prevHasMultipleWords = currentText.split(/\s+/).length >= 4;
    const prevIsHeading =
      !BULLET_START_RE.test(currentText) &&
      currentText.length < 36 &&
      !prevEndsConnector &&
      line.height < prevLine.height * 0.92;

    const shouldJoin =
      isCloseVertically &&
      !nextStartsBullet &&
      !prevEndsTerminal &&
      !prevIsHeading &&
      (prevEndsHyphen ||
        nextStartsLower ||
        (prevEndsConnector && prevHasMultipleWords));

    if (shouldJoin) {
      if (prevEndsHyphen && nextStartsLower) {
        currentText = currentText.slice(0, -1) + line.text;
      } else {
        currentText = `${currentText} ${line.text}`;
      }
    } else {
      paragraphs.push(currentText);
      currentText = line.text;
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

  // Filter out clearly full-width header/footer items when searching for a body gutter
  const bodyCandidates = items.filter(
    (item) => item.x1 - item.x0 <= effectiveSpan * 0.62,
  );
  if (bodyCandidates.length < 6) {
    return null;
  }

  const searchMin = minX + contentSpan * 0.22;
  const searchMax = minX + contentSpan * 0.78;

  // Build candidate X intervals occupied by body items
  const intervals = bodyCandidates
    .map((item) => ({ x0: item.x0, x1: item.x1, y: item.y }))
    .sort((a, b) => a.x0 - b.x0);

  // Merge overlapping X intervals to discover clean vertical whitespace corridors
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

    // Too many body items crossing the split means it's not a real column gutter
    if (crossingItems.length > Math.max(2, Math.floor(bodyCandidates.length * 0.2))) {
      return;
    }

    const leftLines = groupIntoVisualLines(leftItems);
    const rightLines = groupIntoVisualLines(rightItems);
    if (leftLines.length < 2 || rightLines.length < 2) {
      return;
    }

    // Check vertical Y overlap between left and right columns
    const leftMinY = Math.min(...leftLines.map((l) => l.y));
    const leftMaxY = Math.max(...leftLines.map((l) => l.y));
    const rightMinY = Math.min(...rightLines.map((l) => l.y));
    const rightMaxY = Math.max(...rightLines.map((l) => l.y));
    const overlap = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);

    if (overlap < 12) {
      return;
    }

    const score = gapWidth * 2 + overlap + Math.min(leftLines.length, rightLines.length) * 15;
    if (bestHolder.value === null || score > bestHolder.value.score) {
      bestHolder.value = { splitX, gapWidth, score };
    }
  };

  // First check exact empty X corridors from merged intervals
  for (let i = 1; i < merged.length; i += 1) {
    const prev = merged[i - 1];
    const curr = merged[i];
    if (prev !== undefined && curr !== undefined) {
      const gapWidth = curr.x0 - prev.x1;
      const splitX = (prev.x1 + curr.x0) / 2;
      evaluateCandidate(splitX, gapWidth);
    }
  }

  // Fallback scan (handles pages where 1-2 medium-width lines cross the gutter)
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

  return { splitX: bestHolder.value.splitX, gapWidth: bestHolder.value.gapWidth };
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

  // Segment page vertically into bands delimited by full-width lines (top-to-bottom)
  const sortedDelimiters = [...fullWidthLines].sort((a, b) => b.y - a.y);
  const outputBlocks: string[] = [];

  const emitColumnBand = (bandItems: readonly PositionedItem[]) => {
    if (bandItems.length === 0) {
      return;
    }
    const left = bandItems.filter((item) => item.x1 <= splitX + 2);
    const right = bandItems.filter((item) => item.x0 >= splitX - 2);

    const leftParagraphs = mergeWrappedLines(groupIntoVisualLines(left));
    const rightParagraphs = mergeWrappedLines(groupIntoVisualLines(right));

    if (leftParagraphs.length > 0) {
      outputBlocks.push(leftParagraphs.join("\n"));
    }
    if (rightParagraphs.length > 0) {
      outputBlocks.push(rightParagraphs.join("\n"));
    }
  };

  let upperBoundY = Number.POSITIVE_INFINITY;
  for (const delimiter of sortedDelimiters) {
    const bandItems = columnItems.filter(
      (item) => item.y < upperBoundY && item.y > delimiter.y + delimiter.height * 0.5,
    );
    emitColumnBand(bandItems);
    outputBlocks.push(delimiter.text);
    upperBoundY = delimiter.y - delimiter.height * 0.5;
  }

  const trailingBand = columnItems.filter((item) => item.y <= upperBoundY);
  emitColumnBand(trailingBand);

  return {
    text: outputBlocks.filter((block) => block.trim().length > 0).join("\n"),
    columnsDetected: 2,
  };
}
