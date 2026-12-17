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
    for (const key of ["mode", "dpi", "pages", "textAsPath"]) {
      if (body[key] !== undefined && body[key] !== null) fields[key] = String(body[key]);
    }

    let response: Response;
    try {
      response = await fetch(blobUrl, { cache: "no-store" });
    } catch {
      throw new PdfInputError(
        "Could not reach the uploaded file. Please try uploading it again.",
        502,
        "BLOB_FETCH_FAILED"
      );
    }
    if (!response.ok) {
      throw new PdfInputError(
        `Could not download the uploaded file (HTTP ${response.status}). Please try uploading it again.`,
        502,
        "BLOB_FETCH_FAILED"
      );
    }

    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > maxBytes) {
      throw new PdfInputError(
        `"${name}" is larger than the ${maxLabel} limit.`,
        413,
        "TOO_LARGE"
      );
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) {
      throw new PdfInputError("The PDF file is empty.", 400, "EMPTY_FILE");
    }
    if (buffer.length > maxBytes) {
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
