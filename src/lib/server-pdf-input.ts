import type { NextRequest } from "next/server";

/**
 * Shared request parsing for the PDF API routes.
 *
 * Accepts two shapes:
 *  - multipart/form-data with a `file` field (local dev and small direct uploads)
 *  - application/json with `{ blobUrl, name, ...fields }` (files uploaded
 *    directly to Vercel Blob from the browser, bypassing Vercel's 4.5 MB
 *    function request-body limit)
 */

export type PdfRequestInput = {
  name: string;
  buffer: Buffer;
  blobUrl?: string;
  fields: Record<string, string>;
};

export class PdfInputError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.name = "PdfInputError";
    this.status = status;
    this.code = code;
  }
}

export function sanitizePdfName(raw: string): string {
  return (raw || "document.pdf").replace(/[\x00-\x1f<>:"/\\|?*]/g, "_").slice(0, 240);
}

/** Only accept HTTPS URLs served by Vercel Blob (prevents SSRF via blobUrl). */
export function validateBlobUrl(raw: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (!url.hostname.endsWith(".blob.vercel-storage.com")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function deletePdfBlob(blobUrl?: string): Promise<void> {
  if (!blobUrl) return;
  try {
    const { del } = await import("@vercel/blob");
    await del(blobUrl);
  } catch (error) {
    console.warn("[blob] could not delete temporary upload:", error);
  }
}

/**
 * Download a Blob we uploaded moments ago.
 *
 * Dashboard-created Vercel Blob stores are private by default: private blobs
 * cannot be fetched with a plain HTTP request, they must be read through the
 * SDK (which authenticates with BLOB_READ_WRITE_TOKEN). Public stores are
 * still supported through the plain-fetch fallback.
 */
async function downloadUploadedBlob(
  blobUrl: string
): Promise<{ buffer: Buffer; declaredSize: number } | null> {
  // 1) Private store: authenticated SDK read.
  try {
    const { get } = await import("@vercel/blob");
    const result = await get(blobUrl, { access: "private", useCache: false });
    if (result && result.statusCode === 200) {
      const reader = result.stream.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          total += value.byteLength;
        }
      }
      return { buffer: Buffer.concat(chunks, total), declaredSize: result.blob.size ?? total };
    }
  } catch {
    // Not a private blob we can read via the SDK; try the public path below.
  }

  // 2) Public store: plain HTTP fetch.
  try {
    const response = await fetch(blobUrl, { cache: "no-store" });
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length") || 0);
    const buffer = Buffer.from(await response.arrayBuffer());
    return { buffer, declaredSize: declared || buffer.length };
  } catch {
    return null;
  }
}

export async function readPdfRequest(
  req: NextRequest,
  maxBytes: number,
  maxLabel: string
): Promise<PdfRequestInput> {
  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      throw new PdfInputError("Invalid JSON body");
    }

    const blobUrl = validateBlobUrl(String(body.blobUrl ?? ""));
    if (!blobUrl) {
      throw new PdfInputError("Missing or invalid uploaded file reference", 400, "BAD_BLOB_URL");
    }

    const name = sanitizePdfName(String(body.name ?? "document.pdf"));
    if (!name.toLowerCase().endsWith(".pdf")) {
      throw new PdfInputError("Only PDF files are supported", 400, "NOT_PDF");
    }

    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(body)) {
      if (key === "blobUrl" || key === "name") continue;
      if (value !== undefined && value !== null && typeof value !== "object") {
        fields[key] = String(value);
      }
    }

    const downloaded = await downloadUploadedBlob(blobUrl);
    if (!downloaded) {
      throw new PdfInputError(
        "Could not download the uploaded file. Please try uploading it again; if this keeps happening, disconnect and reconnect the Vercel Blob store, then redeploy.",
        502,
        "BLOB_FETCH_FAILED"
      );
    }

    const buffer = downloaded.buffer;
    if (buffer.length === 0) {
      throw new PdfInputError("The PDF file is empty.", 400, "EMPTY_FILE");
    }
    if (downloaded.declaredSize > maxBytes || buffer.length > maxBytes) {
      throw new PdfInputError(
        `"${name}" is larger than the ${maxLabel} limit.`,
        413,
        "TOO_LARGE"
      );
    }

    return { name, buffer, blobUrl, fields };
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") {
    throw new PdfInputError("Missing PDF file");
  }

  const name = sanitizePdfName((file as File).name || "document.pdf");
  if (!name.toLowerCase().endsWith(".pdf")) {
    throw new PdfInputError("Only PDF files are supported", 400, "NOT_PDF");
  }
  if (file.size === 0) {
    throw new PdfInputError("The PDF file is empty.", 400, "EMPTY_FILE");
  }
  if (file.size > maxBytes) {
    throw new PdfInputError(
      `"${name}" is larger than the ${maxLabel} limit.`,
      413,
      "TOO_LARGE"
    );
  }

  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") fields[key] = value;
  }

  return {
    name,
    buffer: Buffer.from(await file.arrayBuffer()),
    fields,
  };
}
