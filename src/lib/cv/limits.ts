/**
 * Límites provisionales de arquitectura para la importación de CV en PDF y entradas de P2.
 * Cada límite vive en una sola constante hasta confirmación del autor.
 */

/** Tamaño máximo provisional de archivo PDF: 5 MiB. */
export const MAX_CV_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** Número máximo provisional de páginas por PDF. */
export const MAX_CV_PAGES = 10;

/** Tiempo máximo provisional para leer y extraer texto de un PDF en navegador (ms). */
export const MAX_CV_EXTRACTION_TIMEOUT_MS = 15_000;

/** Caracteres alfanuméricos mínimos para considerar que un PDF tiene texto seleccionable útil. */
export const MIN_EXTRACTABLE_TEXT_CHARS = 20;

/** Bytes iniciales donde se busca la firma real %PDF- del archivo. */
export const PDF_MAGIC_SEARCH_BYTES = 1024;

/** Longitud máxima total del texto editable extraído del CV. */
export const MAX_CV_TEXT_LENGTH = 20_000;

/** Longitud máxima para vacante pegada o puesto escrito. */
export const MAX_VACANCY_LENGTH = 6_000;

/** Longitud máxima mostrada como resumen del puesto en encabezados. */
export const MAX_TARGET_ROLE_DISPLAY_LENGTH = 120;

/** Longitud máxima por respuesta en las preguntas guiadas sin CV. */
export const MAX_GUIDED_ANSWER_LENGTH = 2_000;

/** Máximo de hechos propuestos automáticamente a partir de un CV. */
export const MAX_PROPOSED_FACTS = 25;

export function formatFileSizeLimitLabel(
  bytes: number = MAX_CV_FILE_SIZE_BYTES,
): string {
  const mib = bytes / (1024 * 1024);
  return Number.isInteger(mib) ? `${mib} MiB` : `${mib.toFixed(1)} MiB`;
}
