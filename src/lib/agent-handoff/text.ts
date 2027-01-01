const DIACRITICS = /\p{M}/gu;

export function foldAccents(value: string): string {
  return value.normalize("NFD").replace(DIACRITICS, "").toLowerCase();
}

/** Compara frases ignorando mayúsculas, tildes, puntuación y espacios. */
export function comparisonKey(value: string): string {
  return foldAccents(value)
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
}
