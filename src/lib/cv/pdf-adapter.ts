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

async function loadPdfJs() {
  if (typeof window === "undefined") {
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  }

  const pdfjs = await import("pdfjs-dist");
  // Self-hosted worker served by this Next.js app with explicit version query (no CDN).
  pdfjs.GlobalWorkerOptions.workerSrc = `/api/pdf-worker?v=${encodeURIComponent(pdfjs.version)}`;
  return pdfjs;
}

/**
 * Extrae texto revisable página por página desde bytes de PDF usando pdfjs-dist
 * de forma diferida, acotada por tiempo, cancelable y sin renderizar el documento.
 *
 * Nota sobre pdfjs-dist 6.5.438: la opción histórica `isEvalSupported` fue eliminada
 * en la serie 6.x (no evalúa código de PDF); además desactivamos fuentes externas,
 * fetch desde worker, WebAssembly, XFA, streaming y renderizado en worker.
 */
export async function extractCvFromBytes(
  bytes: Uint8Array,
  rawFileName: string,
  options: ExtractCvOptions = {},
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
  let timedOut = false;
  let cancelled = false;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let loadingTask: { destroy(): Promise<void> } | null = null;

  const destroyTaskSafely = () => {
    const task = loadingTask;
    loadingTask = null;
    if (task !== null) {
      void task.destroy().catch(() => {});
    }
  };

  const onAbort = () => {
    cancelled = true;
    destroyTaskSafely();
  };

  if (options.signal !== undefined) {
    options.signal.addEventListener("abort", onAbort, { once: true });
  }

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      destroyTaskSafely();
      reject(new Error("CV_EXTRACTION_TIMEOUT"));
    }, timeoutMs);
  });

  const runExtraction = async (): Promise<CvExtractionResult> => {
    if (cancelled || options.signal?.aborted) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
    }

    const pdfjs = await loadPdfJs();

    if (cancelled || options.signal?.aborted) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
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
    loadingTask = task;

    const doc = await task.promise;
    const pageCount = doc.numPages;

    if (cancelled || options.signal?.aborted) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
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
      if (cancelled || options.signal?.aborted) {
        return makeError("cancelled", fileName, "Lectura cancelada.");
      }
      if (timedOut) {
        return makeError(
          "timeout",
          fileName,
          "La lectura del PDF tardó demasiado y se detuvo.",
          { fileSizeBytes, pageCount },
        );
      }

      options.onProgress?.({ currentPage: pageNumber, totalPages: pageCount });

      const page = await doc.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const textItems: PdfTextItem[] = [];

        for (const rawItem of content.items) {
          if (
            typeof rawItem === "object" &&
            rawItem !== null &&
            "str" in rawItem &&
            typeof rawItem.str === "string"
          ) {
            const transform = Array.isArray(rawItem.transform)
              ? rawItem.transform
              : [1, 0, 0, 1, 0, 0];
            textItems.push({
              str: rawItem.str,
              x: typeof transform[4] === "number" ? transform[4] : 0,
              y: typeof transform[5] === "number" ? transform[5] : 0,
              width: typeof rawItem.width === "number" ? rawItem.width : 0,
              height:
                typeof rawItem.height === "number" && rawItem.height > 0
                  ? rawItem.height
                  : Math.abs(
                      typeof transform[3] === "number" ? transform[3] : 11,
                    ),
              hasEOL: "hasEOL" in rawItem ? Boolean(rawItem.hasEOL) : false,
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
  };

  try {
    return await Promise.race([runExtraction(), timeoutPromise]);
  } catch (error) {
    if (cancelled || options.signal?.aborted || isAbortError(error)) {
      return makeError("cancelled", fileName, "Lectura cancelada.");
    }
    if (timedOut || (error instanceof Error && error.message === "CV_EXTRACTION_TIMEOUT")) {
      return makeError(
        "timeout",
        fileName,
        "La lectura del PDF tardó demasiado y se detuvo.",
        { fileSizeBytes },
      );
    }
    if (isPasswordError(error)) {
      return makeError(
        "protected",
        fileName,
        "Este PDF está protegido con contraseña y no se puede abrir.",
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
  options: ExtractCvOptions = {},
): Promise<CvExtractionResult> {
  const fileName = sanitizeDisplayFileName(file.name);

  if (options.signal?.aborted) {
    return makeError("cancelled", fileName, "Lectura cancelada.");
  }

  // Comprueba tamaño antes de leer el archivo entero en memoria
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
