"use client";

import { uploadPresigned } from "@vercel/blob/client";

/**
 * Browser-side PDF upload helper.
 *
 * Files up to DIRECT_MAX_BYTES are sent straight to our API route as
 * multipart form data (works locally and on hosts without Vercel Blob).
 * Larger files are uploaded directly from the browser to Vercel Blob when the
 * deployment has a Blob store connected (OIDC by default, or a read-write
 * token), then the API route downloads the blob server-side. That bypasses
 * Vercel's 4.5 MB function request-body limit.
 *
 * When running locally without any Blob credentials, large files are still
 * sent directly because localhost has no 4.5 MB request limit.
 */

export const DIRECT_MAX_BYTES = 3.5 * 1024 * 1024;
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

type BlobStatus = {
  enabled: boolean;
  runtime?: "vercel" | "local";
  auth?: "oidc" | "token" | "none";
  reason?: string;
};

let statusPromise: Promise<BlobStatus> | null = null;

function fetchBlobStatus(): Promise<BlobStatus> {
  return fetch("/api/blob-upload", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return { enabled: false };
      const data = (await res.json()) as BlobStatus;
      return {
        enabled: Boolean(data.enabled),
        runtime: data.runtime,
        auth: data.auth,
        reason: data.reason,
      };
    })
    .catch(() => ({ enabled: false }));
}

function blobStatus(): Promise<BlobStatus> {
  if (!statusPromise) statusPromise = fetchBlobStatus();
  return statusPromise;
}

function blobHelp(status: BlobStatus): string {
  if (status.auth === "oidc" || status.auth === "none") {
    return (
      "The Vercel Blob store is connected, but this deployment has no usable Blob credentials " +
      "(Vercel's Container preset does not receive an OIDC token). Open the Blob store → Projects → " +
      "Update Project Connection and enable \"Add a read-write token env var to this connection\" " +
      "(or add BLOB_READ_WRITE_TOKEN in Project Settings → Environment Variables), then redeploy."
    );
  }
  return status.reason
    ? `Vercel Blob credentials check failed: ${status.reason}`
    : "Vercel Blob credentials are not available on this deployment.";
}

function safeName(name: string): string {
  return (name || "document.pdf").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
}

async function uploadToBlob(file: File): Promise<string> {
  const blob = await uploadPresigned(`pdf-tools/${Date.now()}-${safeName(file.name)}`, file, {
    // The dashboard-created Blob store is private by default. Private blobs are
    // only readable server-side through the SDK with the project's credentials.
    access: "private",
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
    const status = await blobStatus();

    if (status.enabled) {
      let blobUrl: string;
      try {
        blobUrl = await uploadToBlob(file);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown upload error";
        // uploadPresigned hides the route's error body behind a generic
        // "Failed to retrieve the presigned URL" message; fetch the fresh
        // status to include the actual reason.
        let extra = "";
        if (/presigned URL/i.test(msg)) {
          statusPromise = null;
          const fresh = await blobStatus();
          if (!fresh.enabled && fresh.reason) {
            extra = ` — ${fresh.reason}. ${blobHelp(fresh)}`;
          } else if (!fresh.enabled && fresh.auth) {
            extra = ` — ${blobHelp(fresh)}`;
          }
        }
        throw new Error(`Uploading "${file.name}" failed: ${msg}${extra}`);
      }
      return fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blobUrl, name: file.name, ...fields }),
      });
    }

    // Local dev/self-host without Blob credentials: no 4.5 MB limit applies.
    if (status.runtime === "local") {
      const form = new FormData();
      form.append("file", file);
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      return fetch(endpoint, { method: "POST", body: form });
    }

    throw new Error(
      `This PDF is larger than the direct upload limit (4.5 MB on Vercel). ${blobHelp(status)}`
    );
  }

  const form = new FormData();
  form.append("file", file);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return fetch(endpoint, { method: "POST", body: form });
}
