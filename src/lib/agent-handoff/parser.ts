import {
  MAX_FAULTS,
  MAX_REASON_LENGTH,
  MAX_SENTENCE_LENGTH,
  MAX_SUMMARY_LENGTH,
} from "./limits.ts";
import { comparisonKey, foldAccents } from "./text.ts";
import type {
  AgentFault,
  DiscardedFault,
  FaultType,
  FieldName,
  ParseError,
  ParseResult,
} from "./types.ts";

const REQUIRED: readonly FieldName[] = ["DIJE", "MEJOR", "POR QUÉ", "TIPO"];

const FIELD_BY_KEY: Readonly<Record<string, FieldName>> = {
  dije: "DIJE",
  mejor: "MEJOR",
  "por que": "POR QUÉ",
  porque: "POR QUÉ",
  tipo: "TIPO",
  falto: "FALTÓ",
};

const QUOTE_PAIRS: readonly (readonly [string, string])[] = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
  ["`", "`"],
  ["*", "*"],
  ["_", "_"],
];

type Line =
  | { readonly kind: "blank" }
  | { readonly kind: "separator" }
  | { readonly kind: "field"; readonly field: FieldName; value: string }
  | { readonly kind: "text"; readonly text: string };

type Block = Map<FieldName, string>;

function stripMarkers(line: string): string {
  return line
    .replace(/^```[\w-]*/, "")
    .replace(/```$/, "")
    .trim()
    .replace(/^(?:>\s*|#{1,6}\s*|[-*+•·▪–—]\s+|\d{1,2}[.)]\s+)+/, "");
}

function cleanValue(raw: string): string {
  let value = raw
    .trim()
    .replace(/^\*\*(?=\s|$)/, "")
    .replace(/\\$/, "")
    .trim()
    .replace(
      /(?<![\p{L}\p{N}])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\p{L}\p{N}])/gu,
      "$1",
    );
  for (const marker of ["**", "__"]) {
    if (value.startsWith(marker) && value.indexOf(marker, 2) === -1) {
      value = value.slice(2).trim();
    }
    if (value.endsWith(marker) && value.indexOf(marker) === value.length - 2) {
      value = value.slice(0, -2).trim();
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const [open, close] of QUOTE_PAIRS) {
      const inner = value.slice(1, -1);
      if (
        value.length >= 2 &&
        value.startsWith(open) &&
        value.endsWith(close) &&
        !inner.includes(open) &&
        !inner.includes(close)
      ) {
        value = inner.trim();
        changed = true;
      }
    }
  }
  // Los marcadores del formato copiado sin rellenar no son contenido.
  return /^(?:<[^<>]*>|\[[^[\]]*\]|…|\.{3}|-+)?$/.test(value) ? "" : value;
}

function classify(raw: string): Line {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: "blank" };
  }
  if (/^```[\w-]*$/.test(trimmed)) {
    return { kind: "text", text: "" };
  }
  if (/^(?:[-=_*]\s*){3,}$/.test(trimmed)) {
    return { kind: "separator" };
  }
  const line = stripMarkers(trimmed);
  const heading = foldAccents(line).replace(/[*_#`]/g, "").trim();
  if (/^(?:fallo|error|correccion)\s*(?:n[.º°]?\s*)?#?\d{1,2}\s*[:.)-]?$/.test(heading)) {
    return { kind: "separator" };
  }
  const match =
    /^[\s*_`"'“”‘’«»]*(\p{L}+(?:\s+\p{L}+)?)[\s*_`"'“”‘’«»]*[:：](.*)$/u.exec(
      line,
    );
  const field =
    match && FIELD_BY_KEY[foldAccents(match[1] ?? "").replace(/\s+/g, " ")];
  if (match && field) {
    let value = match[2] ?? "";
    // Comillas que abren antes de la clave y cierran al final de la línea.
    const opening = /^[\s*_]*(["“«])/.exec(line)?.[1];
    const closing = opening === "“" ? "”" : opening === "«" ? "»" : opening;
    if (closing && value.trimEnd().endsWith(closing)) {
      value = value.trimEnd().slice(0, -1);
    }
    return { kind: "field", field, value: cleanValue(value) };
  }
  return { kind: "text", text: line };
}

function isHeader(raw: string): boolean {
  const line = foldAccents(stripMarkers(raw.trim()))
    .replace(/[*_`#"'“”«»]/g, "")
    .replace(/[:.]\s*$/, "")
    .trim();
  return /^solutions[\s\-‐-―]*cards\s*1$/.test(line);
}

/**
 * Une el valor escrito en la línea siguiente a su clave, o partido en varias,
 * solo cuando está encajado entre campos. El texto posterior se ignora.
 */
function joinContinuations(lines: readonly Line[]): Line[] {
  const result: Line[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const previous = result.at(-1);
    if (line.kind !== "text" || previous?.kind !== "field") {
      result.push(line);
      continue;
    }
    let next = i + 1;
    while (lines[next]?.kind === "text") {
      next += 1;
    }
    const sandwiched = lines[next]?.kind === "field";
    // Tras un «FALTÓ:» vacío suele venir la despedida del agente, no su valor.
    const onNextLine = previous.value === "" && previous.field !== "FALTÓ";
    if (onNextLine || (sandwiched && previous.field !== "TIPO")) {
      previous.value = `${previous.value} ${cleanValue(line.text)}`.trim();
    } else {
      result.push(line);
    }
  }
  return result;
}

function hasAllRequired(block: Block): boolean {
  return REQUIRED.every((field) => block.has(field));
}

function isRequiredField(line: Line | undefined): boolean {
  return line?.kind === "field" && line.field !== "FALTÓ";
}

function splitBlocks(lines: readonly Line[]): Block[] {
  const blocks: Block[] = [];
  let block: Block = new Map();
  let compact = false;
  let blank = false;
  let separator = false;

  const close = () => {
    if (block.size > 0) {
      blocks.push(block);
      block = new Map();
    }
    compact = false;
  };

  lines.forEach((line, i) => {
    if (line.kind === "blank") {
      blank = true;
    } else if (line.kind === "separator") {
      separator = true;
    } else if (line.kind === "field") {
      // Un campo pegado al siguiente abre un grupo nuevo tras una línea en blanco.
      const startsGroup = isRequiredField(lines[i + 1]);
      const trailingMissed =
        line.field === "FALTÓ" && !block.has("FALTÓ") && !startsGroup;
      // La línea en blanco separa si este bloque no las usa entre sus campos.
      if (
        block.has(line.field) ||
        separator ||
        (blank &&
          !trailingMissed &&
          (compact || startsGroup || hasAllRequired(block)))
      ) {
        close();
      }
      compact ||=
        block.size > 0 && isRequiredField(line) && isRequiredField(lines[i - 1]);
      block.set(line.field, line.value);
      blank = false;
      separator = false;
    }
  });
  close();
  return blocks;
}

function parseType(value: string): FaultType | null {
  const match =
    /^(gramatica|vocabulario|claridad|pronunciacion)\s*(?:\([^()]*\))?\s*\.?$/.exec(
      foldAccents(value),
    );
  return (match?.[1] as FaultType | undefined) ?? null;
}

/** FNV-1a de 64 bits: identificador estable, sin fines criptográficos. */
function contentId(type: FaultType, said: string, better: string): string {
  const source = JSON.stringify([
    type === "pronunciacion",
    comparisonKey(said) || said,
    comparisonKey(better) || better,
  ]);
  let hash = 0xcbf29ce484222325n;
  for (const char of source) {
    hash ^= BigInt(char.codePointAt(0)!);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `agente-${hash.toString(16).padStart(16, "0")}`;
}

function toFault(block: Block): AgentFault | DiscardedFault["problem"] {
  const missingFields = REQUIRED.filter((field) => !block.get(field));
  if (missingFields.length > 0) {
    return { kind: "missing", fields: missingFields };
  }
  const limits: readonly (readonly [FieldName, number])[] = [
    ["DIJE", MAX_SENTENCE_LENGTH],
    ["MEJOR", MAX_SENTENCE_LENGTH],
    ["POR QUÉ", MAX_REASON_LENGTH],
    ["FALTÓ", MAX_SENTENCE_LENGTH],
  ];
  const tooLong = limits
    .filter(([field, max]) => (block.get(field)?.length ?? 0) > max)
    .map(([field]) => field);
  if (tooLong.length > 0) {
    return { kind: "too_long", fields: tooLong };
  }
  const type = parseType(block.get("TIPO")!);
  if (type === null) {
    return { kind: "unknown_type" };
  }
  const said = block.get("DIJE")!;
  const better = block.get("MEJOR")!;
  const missed = block.get("FALTÓ");
  const noMissed =
    !missed || /^(?:nada|ninguno|ninguna|no|n\/a|-)\.?$/i.test(missed);
  return {
    id: contentId(type, said, better),
    type,
    said,
    better,
    reason: block.get("POR QUÉ")!,
    ...(noMissed ? {} : { missed }),
  };
}

function failure(
  error: ParseError,
  missing: readonly string[] = [],
  discarded: readonly DiscardedFault[] = [],
): ParseResult {
  return { ok: false, error, missing, discarded };
}

/** El texto pegado es un dato: solo se extraen campos, nunca se interpreta. */
export function parseSummary(input: string): ParseResult {
  if (input.trim().length === 0) {
    return failure("empty", [SUMMARY_FORMAT_HEADER, ...REQUIRED]);
  }
  if (input.length > MAX_SUMMARY_LENGTH) {
    return failure("too_long");
  }

  const raw = input
    .normalize("NFC")
    // Controles, caracteres invisibles y marcas que invierten el orden visual.
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "")
    .split(/\r\n|[\n\r\u2028\u2029]/);
  const headerIndex = raw.findIndex(isHeader);
  // Una cabecera repetida empieza otro resumen: cierra el bloque abierto.
  const body = raw
    .slice(headerIndex + 1)
    .map((line): Line =>
      isHeader(line) ? { kind: "separator" } : classify(line),
    );
  const blocks = splitBlocks(joinContinuations(body));

  if (headerIndex === -1) {
    const present = new Set(blocks.flatMap((block) => [...block.keys()]));
    const missing = [
      SUMMARY_FORMAT_HEADER,
      ...REQUIRED.filter((field) => !present.has(field)),
    ];
    return failure("missing_header", missing);
  }

  const faults = new Map<string, AgentFault>();
  const discarded: DiscardedFault[] = [];
  let duplicates = 0;
  let templates = 0;

  blocks.forEach((block, index) => {
    if (block.size >= 4 && [...block.values()].every((value) => value === "")) {
      templates += 1;
      return;
    }
    const result = toFault(block);
    if ("kind" in result) {
      discarded.push({ position: index + 1, problem: result });
    } else if (faults.has(result.id)) {
      duplicates += 1;
    } else {
      faults.set(result.id, result);
    }
  });

  if (faults.size === 0) {
    if (templates > 0 && discarded.length === 0) {
      return failure("template");
    }
    const missing = new Set<FieldName>(blocks.length === 0 ? REQUIRED : []);
    for (const { problem } of discarded) {
      if (problem.kind === "missing") {
        problem.fields.forEach((field) => missing.add(field));
      }
    }
    return failure(
      "no_faults",
      REQUIRED.filter((field) => missing.has(field)),
      discarded,
    );
  }

  const all = [...faults.values()];
  return {
    ok: true,
    faults: all.slice(0, MAX_FAULTS),
    discarded,
    duplicates,
    overLimit: Math.max(0, all.length - MAX_FAULTS),
  };
}

const SUMMARY_FORMAT_HEADER = "SOLUTIONS-CARDS 1";
