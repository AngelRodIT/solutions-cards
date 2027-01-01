const DIACRITICS = /\p{M}/gu;

export function foldAccents(value: string): string {
  return value.normalize("NFD").replace(DIACRITICS, "").toLowerCase();
}

/**
 * Compara frases ignorando mayúsculas, tildes, puntuación y espacios.
 * Los símbolos («<», «+», «-», «%», «#») se conservan: cambian el significado.
 */
export function comparisonKey(value: string): string {
  return foldAccents(value)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[.,;:"'‘’“”«»()[\]{}…¿?¡`*_|]|!(?!=)/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " $& ")
    .replace(/\s+/g, " ")
    .trim();
}
