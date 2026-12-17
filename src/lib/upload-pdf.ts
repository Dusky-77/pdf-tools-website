"use client";

import { upload } from "@vercel/blob/client";

/**
 * Browser-side PDF upload helper.
 *
 * Files up to DIRECT_MAX_BYTES are sent straight to our API route as
 * multipart form data (works locally and on hosts without Vercel Blob).
 * Larger files are uploaded directly from the browser to Vercel Blob when the
 * deployment has a Blob store connected, then the API route downloads the
 * blob server-side. That bypasses Vercel's 4.5 MB function request-body limit.
 */

export const DIRECT_MAX_BYTES = 3.5 * 1024 * 1024;
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

let enabledPromise: Promise<boolean> | null = null;

function blobUploadsEnabled(): Promise<boolean> {
  if (!enabledPromise) {
    enabledPromise = fetch("/api/blob-upload", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = (await res.json()) as { enabled?: boolean };
        return Boolean(data.enabled);
      })
      .catch(() => false);
  }
  return enabledPromise;
}

function safeName(name: string): string {
  return (name || "document.pdf").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
}

async function uploadToBlob(file: File): Promise<string> {
  const blob = await upload(`pdf-tools/${Date.now()}-${safeName(file.name)}`, file, {
    access: "public",
    handleUploadUrl: "/api/blob-upload",
    contentType: "application/pdf",
    multipart: file.size > 4 * 1024 * 1024,
  });
  return blob.url;
}

/**
 * POST a PDF plus optional string fields to one of the PDF API routes.
 * Returns the raw fetch Response (streamed responses are supported).
 */
export async function postPdf(
  endpoint: string,
  file: File,
  fields: Record<string, string> = {}
): Promise<Response> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `"${file.name}" is larger than the ${Math.round(MAX_PDF_BYTES / 1024 / 1024)} MB limit.`
    );
  }

  if (file.size > DIRECT_MAX_BYTES) {
    if (!(await blobUploadsEnabled())) {
      throw new Error(
        "This PDF is larger than the direct upload limit (about 4.5 MB on Vercel). Connect a Vercel Blob store to the project (Storage → Blob) and redeploy to upload large files, or run the app locally."
      );
    }
    let blobUrl: string;
    try {
      blobUrl = await uploadToBlob(file);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unknown upload error";
      throw new Error(`Uploading "${file.name}" failed: ${msg}`);
    }
    return fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blobUrl, name: file.name, ...fields }),
    });
  }

  const form = new FormData();
  form.append("file", file);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return fetch(endpoint, { method: "POST", body: form });
}
