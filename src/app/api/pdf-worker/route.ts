import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";

interface CachedWorkerAsset {
  readonly bytes: Uint8Array;
  readonly version: string;
}

let cachedWorker: CachedWorkerAsset | null = null;

async function loadWorkerAsset(): Promise<CachedWorkerAsset> {
  if (cachedWorker !== null) {
    return cachedWorker;
  }
  const pkgDir = join(process.cwd(), "node_modules", "pdfjs-dist");
  const [workerBuffer, pkgJsonRaw] = await Promise.all([
    readFile(join(pkgDir, "build", "pdf.worker.min.mjs")),
    readFile(join(pkgDir, "package.json"), "utf8"),
  ]);
  const parsed = JSON.parse(pkgJsonRaw) as { readonly version?: unknown };
  const version =
    typeof parsed.version === "string" && parsed.version.length > 0
      ? parsed.version
      : "unknown";

  cachedWorker = {
    bytes: new Uint8Array(workerBuffer),
    version,
  };
  return cachedWorker;
}

export async function GET(request: NextRequest): Promise<Response> {
  const { bytes, version } = await loadWorkerAsset();
  const requestedVersion = request.nextUrl.searchParams.get("v");

  // Si se pide una versión distinta a la instalada, responder 404 sin caché para no servir un worker incompatible.
  if (requestedVersion !== null && requestedVersion !== version) {
    return new Response("Worker version mismatch", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  const etag = `"pdfjs-worker-${version}"`;
  const cacheControl =
    requestedVersion === version
      ? "public, max-age=31536000, immutable"
      : "public, max-age=0, must-revalidate";

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        "cache-control": cacheControl,
      },
    });
  }

  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": cacheControl,
      etag,
      "x-content-type-options": "nosniff",
    },
  });
}
