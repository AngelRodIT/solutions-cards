import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";

let cachedWorkerBytes: Uint8Array | null = null;

async function loadWorkerBytes(): Promise<Uint8Array> {
  if (cachedWorkerBytes !== null) {
    return cachedWorkerBytes;
  }
  const workerPath = join(
    process.cwd(),
    "node_modules",
    "pdfjs-dist",
    "build",
    "pdf.worker.min.mjs",
  );
  const buffer = await readFile(workerPath);
  cachedWorkerBytes = new Uint8Array(buffer);
  return cachedWorkerBytes;
}

export async function GET(): Promise<Response> {
  const bytes = await loadWorkerBytes();
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
