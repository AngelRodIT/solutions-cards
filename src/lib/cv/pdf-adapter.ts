import {
  MAX_CV_EXTRACTION_TIMEOUT_MS,
  MAX_CV_FILE_SIZE_BYTES,
  MAX_CV_PAGES,
  MAX_CV_TEXT_LENGTH,
  formatFileSizeLimitLabel,
} from "./limits.ts";
import { reconstructPageReadingOrder } from "./reading-order.ts";
import type {
  CvExtractionErrorCode,
  CvExtractionResult,
  ExtractCvOptions,
  ExtractedCvPage,
  PdfTextItem,
} from "./types.ts";
import {
  hasExtractableText,
  hasPdfSignature,
  isWithinCvFileSizeLimit,
  isWithinCvPageLimit,
  sanitizeDisplayFileName,
} from "./validation.ts";

export interface PdfJsPageLike {
  getViewport(params: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: readonly unknown[] }>;
  cleanup(): void;
}

export interface PdfJsDocumentLike {
  readonly numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPageLike>;
}

export interface PdfJsLoadingTaskLike {
  readonly promise: Promise<PdfJsDocumentLike>;
  destroy(): Promise<void>;
}

export interface PdfJsModuleLike {
  getDocument(params: Record<string, unknown>): PdfJsLoadingTaskLike;
}

export interface ExtractCvInternalOptions extends ExtractCvOptions {
  /** Hook opcional para pruebas deterministas de timeout, cancelación y fallos de worker. */
  readonly loadPdfJs?: () => Promise<PdfJsModuleLike>;
  /** Reloj monotónico opcional en milisegundos para pruebas deterministas de plazo. */
  readonly nowMs?: () => number;
}

function makeError(
  code: CvExtractionErrorCode,
  fileName: string,
  message: string,
  extra?: { readonly fileSizeBytes?: number; readonly pageCount?: number },
): CvExtractionResult {
  return {
    ok: false,
    error: {
      code,
      fileName,
      message,
      ...extra,
    },
  };
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      error.message.toLowerCase().includes("aborted") ||
      error.message.toLowerCase().includes("cancelled"))
  );
}

function isPasswordError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as { readonly name?: unknown; readonly code?: unknown };
  return (
    candidate.name === "PasswordException" ||
    candidate.code === 1 ||
    candidate.code === 2
  );
}

function isWorkerLoadError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const msg =
    "message" in error && typeof error.message === "string"
      ? error.message.toLowerCase()
      : "";
  return (
    msg.includes("fake worker") ||
    msg.includes("pdf-worker") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("worker version") ||
    msg.includes("error loading worker") ||
    msg.includes("importing a module script failed")
  );
}

async function defaultLoadPdfJs(): Promise<PdfJsModuleLike> {
  if (typeof window === "undefined") {
    return (await import(
      "pdfjs-dist/legacy/build/pdf.mjs"
    )) as unknown as PdfJsModuleLike;
  }

  const pdfjs = await import("pdfjs-dist");
  // Self-hosted worker served by this Next.js app with explicit version query (no CDN).
  pdfjs.GlobalWorkerOptions.workerSrc = `/api/pdf-worker?v=${encodeURIComponent(pdfjs.version)}`;
  return pdfjs as unknown as PdfJsModuleLike;
}

/**
 * Extrae texto revisable página por página desde bytes de PDF usando pdfjs-dist
 * de forma diferida, acotada por tiempo, cancelable y sin renderizar el documento.
 *
 * Tras plazo vencido o cancelación no se inicia ninguna tarea y toda tarea iniciada se destruye.
 */
export async function extractCvFromBytes(
  bytes: Uint8Array,
  rawFileName: string,
  options: ExtractCvInternalOptions = {},
): Promise<CvExtractionResult> {
  const fileName = sanitizeDisplayFileName(rawFileName);
  const fileSizeBytes = bytes.byteLength;

  if (options.signal?.aborted) {
    return makeError("cancelled", fileName, "Lectura cancelada.");
  }

  if (fileSizeBytes === 0) {
    return makeError(
      "corrupted",
      fileName,
      "El archivo está vacío o dañado y no se pudo abrir.",
      { fileSizeBytes },
    );
  }

  if (!isWithinCvFileSizeLimit(fileSizeBytes)) {
    return makeError(
      "file_too_large",
      fileName,
      `El archivo supera el límite provisional de ${formatFileSizeLimitLabel(MAX_CV_FILE_SIZE_BYTES)}.`,
      { fileSizeBytes },
    );
  }

  if (!hasPdfSignature(bytes)) {
    return makeError(
      "not_a_pdf",
      fileName,
      "Este archivo no tiene la firma real de un documento PDF.",
      { fileSizeBytes },
    );
  }

  const timeoutMs = options.timeoutMs ?? MAX_CV_EXTRACTION_TIMEOUT_MS;
  const loader = options.loadPdfJs ?? defaultLoadPdfJs;
  const nowMs = options.nowMs ?? (() => performance.now());
  const startedAtMs = nowMs();
  const deadlineMs = startedAtMs + timeoutMs;

  let timedOut = false;
  let cancelled = false;
  let settled = false;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let activeTask: PdfJsLoadingTaskLike | null = null;

  const destroyTaskSafely = (taskToDestroy?: PdfJsLoadingTaskLike | null) => {
    const target = taskToDestroy ?? activeTask;
    if (target === activeTask) {
      activeTask = null;
    }
    if (target !== null) {
      void target.destroy().catch(() => {});
    }
  };

  const hasDeadlineExpired = (): boolean => {
    if (timedOut) {
      return true;
    }
    if (nowMs() >= deadlineMs) {
      timedOut = true;
      destroyTaskSafely();
      return true;
    }
    return false;
  };

  const isStopped = () =>
    settled ||
    cancelled ||
    Boolean(options.signal?.aborted) ||
    hasDeadlineExpired();

  const onAbort = () => {
    cancelled = true;
    destroyTaskSafely();
  };

  if (options.signal !== undefined) {
    options.signal.addEventListener("abort", onAbort, { once: true });
  }

  const abortRacePromise = new Promise<never>((_, reject) => {
    if (options.signal !== undefined) {
      options.signal.addEventListener(
        "abort",
        () => {
          reject(new Error("CV_EXTRACTION_CANCELLED"));
        },
        { once: true },
      );
    }
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      destroyTaskSafely();
      reject(new Error("CV_EXTRACTION_TIMEOUT"));
    }, timeoutMs);
  });

  const runExtraction = async (): Promise<CvExtractionResult> => {
    let localTask: PdfJsLoadingTaskLike | null = null;
    try {
      if (isStopped()) {
        return makeError(
          timedOut ? "timeout" : "cancelled",
          fileName,
          timedOut
            ? "La lectura del PDF tardó demasiado y se detuvo."
            : "Lectura cancelada.",
        );
      }

      const pdfjs = await loader();

      // Nunca iniciar una tarea después de vencido el plazo o cancelada la lectura
      if (isStopped()) {
        return makeError(
          timedOut ? "timeout" : "cancelled",
          fileName,
          timedOut
            ? "La lectura del PDF tardó demasiado y se detuvo."
            : "Lectura cancelada.",
        );
      }

      // Pass a copy because PDF.js may transfer ownership of the underlying ArrayBuffer to its worker.
      const task = pdfjs.getDocument({
        data: bytes.slice(),
        disableFontFace: true,
        useSystemFonts: false,
        useWorkerFetch: false,
        useWasm: false,
        enableXfa: false,
        disableRange: true,
        disableStream: true,
        disableAutoFetch: true,
        disableWorkerRendering: true,
        stopAtErrors: true,
        verbosity: 0,
      });
      localTask = task;
      activeTask = task;

      if (isStopped()) {
        destroyTaskSafely(localTask);
        localTask = null;
        return makeError(
          timedOut ? "timeout" : "cancelled",
          fileName,
          timedOut
            ? "La lectura del PDF tardó demasiado y se detuvo."
            : "Lectura cancelada.",
        );
      }

      const doc = await task.promise;
      const pageCount = doc.numPages;

      if (isStopped()) {
        return makeError(
          timedOut ? "timeout" : "cancelled",
          fileName,
          timedOut
            ? "La lectura del PDF tardó demasiado y se detuvo."
            : "Lectura cancelada.",
        );
      }

      if (!isWithinCvPageLimit(pageCount)) {
        return makeError(
          "too_many_pages",
          fileName,
          `El PDF tiene ${pageCount} páginas y el límite provisional es de ${MAX_CV_PAGES} páginas.`,
          { fileSizeBytes, pageCount },
        );
      }

      const pages: ExtractedCvPage[] = [];
      const warnings: string[] = [];
      let multiColumnDetected = false;
      let totalTextLength = 0;
      let truncatedText = false;

      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
        if (isStopped()) {
          return makeError(
            timedOut ? "timeout" : "cancelled",
            fileName,
            timedOut
              ? "La lectura del PDF tardó demasiado y se detuvo."
              : "Lectura cancelada.",
            { fileSizeBytes, pageCount },
          );
        }

        options.onProgress?.({ currentPage: pageNumber, totalPages: pageCount });

        if (isStopped()) {
          return makeError(
            timedOut ? "timeout" : "cancelled",
            fileName,
            timedOut
              ? "La lectura del PDF tardó demasiado y se detuvo."
              : "Lectura cancelada.",
            { fileSizeBytes, pageCount },
          );
        }

        const page = await doc.getPage(pageNumber);
        try {
          if (isStopped()) {
            return makeError(
              timedOut ? "timeout" : "cancelled",
              fileName,
              timedOut
                ? "La lectura del PDF tardó demasiado y se detuvo."
                : "Lectura cancelada.",
              { fileSizeBytes, pageCount },
            );
          }

          const viewport = page.getViewport({ scale: 1 });
          const content = await page.getTextContent();
          if (isStopped()) {
            return makeError(
              timedOut ? "timeout" : "cancelled",
              fileName,
              timedOut
                ? "La lectura del PDF tardó demasiado y se detuvo."
                : "Lectura cancelada.",
              { fileSizeBytes, pageCount },
            );
          }
          const textItems: PdfTextItem[] = [];

          for (const rawItem of content.items) {
            if (typeof rawItem === "object" && rawItem !== null) {
              const itemRecord = rawItem as Record<string, unknown>;
              if (typeof itemRecord.str !== "string") {
                continue;
              }
              const transform = Array.isArray(itemRecord.transform)
                ? itemRecord.transform
                : [1, 0, 0, 1, 0, 0];
              textItems.push({
                str: itemRecord.str,
                x: typeof transform[4] === "number" ? transform[4] : 0,
                y: typeof transform[5] === "number" ? transform[5] : 0,
                width:
                  typeof itemRecord.width === "number" ? itemRecord.width : 0,
                height:
                  typeof itemRecord.height === "number" &&
                  itemRecord.height > 0
                    ? itemRecord.height
                    : Math.abs(
                        typeof transform[3] === "number" ? transform[3] : 11,
                      ),
                hasEOL: Boolean(itemRecord.hasEOL),
              });
            }
          }

          const ordered = reconstructPageReadingOrder(textItems, viewport.width);
          if (ordered.columnsDetected === 2) {
            multiColumnDetected = true;
          }

          const remaining = Math.max(0, MAX_CV_TEXT_LENGTH - totalTextLength);
          const pageText =
            ordered.text.length > remaining
              ? ordered.text.slice(0, remaining)
              : ordered.text;

          if (ordered.text.length > remaining) {
            truncatedText = true;
          }

          totalTextLength += pageText.length;
          pages.push({
            pageNumber,
            text: pageText,
          });
        } finally {
          page.cleanup();
        }
      }

      if (!hasExtractableText(pages)) {
        return makeError(
          "no_extractable_text",
          fileName,
          "No encontramos texto seleccionable en este PDF. Si es un escaneo o imagen, no aplicamos OCR en esta versión.",
          { fileSizeBytes, pageCount },
        );
      }

      if (multiColumnDetected) {
        warnings.push(
          "Detectamos varias columnas; revisa el orden del texto antes de continuar.",
        );
      }
      if (truncatedText) {
        warnings.push(
          "El texto extraído era muy largo y se recortó al máximo editable.",
        );
      }

      const fullText = pages
        .filter((page) => page.text.trim().length > 0)
        .map((page) => page.text)
        .join("\n\n");

      return {
        ok: true,
        fileName,
        fileSizeBytes,
        pageCount,
        pages,
        text: fullText,
        warnings,
      };
    } finally {
      if (localTask !== null) {
        destroyTaskSafely(localTask);
        localTask = null;
      }
    }
  };

  const extractionPromise = runExtraction();
  // Evita rechazos no manejados si Promise.race ya terminó por timeout o cancelación
  extractionPromise.catch(() => {});

  try {
    return await Promise.race([
      extractionPromise,
      timeoutPromise,
      abortRacePromise,
    ]);
  } catch (error) {
    if (
      cancelled ||
      options.signal?.aborted ||
      (error instanceof Error && error.message === "CV_EXTRACTION_CANCELLED")
    ) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
    }
    if (
      timedOut ||
      hasDeadlineExpired() ||
      (error instanceof Error && error.message === "CV_EXTRACTION_TIMEOUT")
    ) {
      return makeError(
        "timeout",
        fileName,
        "La lectura del PDF tardó demasiado y se detuvo.",
        { fileSizeBytes },
      );
    }
    if (isAbortError(error)) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
    }
    if (isPasswordError(error)) {
      return makeError(
        "protected",
        fileName,
        "Este PDF está protegido con contraseña y no se puede abrir.",
        { fileSizeBytes },
      );
    }
    if (isWorkerLoadError(error)) {
      return makeError(
        "worker_load_failed",
        fileName,
        "No pudimos cargar el lector de PDF (la aplicación pudo haberse actualizado). Recarga la página e inténtalo de nuevo.",
        { fileSizeBytes },
      );
    }
    return makeError(
      "corrupted",
      fileName,
      "No pudimos abrir el PDF porque parece estar dañado o incompleto.",
      { fileSizeBytes },
    );
  } finally {
    settled = true;
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    if (options.signal !== undefined) {
      options.signal.removeEventListener("abort", onAbort);
    }
    destroyTaskSafely();
  }
}

export async function extractCv(
  file: File,
  options: ExtractCvInternalOptions = {},
): Promise<CvExtractionResult> {
  const fileName = sanitizeDisplayFileName(file.name);

  if (options.signal?.aborted) {
    return makeError("cancelled", fileName, "Lectura cancelada.");
  }

  if (file.size === 0) {
    return makeError(
      "corrupted",
      fileName,
      "El archivo está vacío o dañado y no se pudo abrir.",
      { fileSizeBytes: 0 },
    );
  }

  if (!isWithinCvFileSizeLimit(file.size)) {
    return makeError(
      "file_too_large",
      fileName,
      `El archivo supera el límite provisional de ${formatFileSizeLimitLabel(MAX_CV_FILE_SIZE_BYTES)}.`,
      { fileSizeBytes: file.size },
    );
  }

  const buffer = await file.arrayBuffer();
  return extractCvFromBytes(new Uint8Array(buffer), fileName, options);
}
