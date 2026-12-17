import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

/**
 * Vercel Blob client-upload token endpoint.
 *
 * GET  /api/blob-upload -> { enabled } so the UI knows whether direct browser
 *                          uploads to Blob are available.
 * POST /api/blob-upload -> issues short-lived upload tokens for the browser.
 *
 * Requires a Blob store connected to the Vercel project (which provides
 * BLOB_READ_WRITE_TOKEN). Without it, the app falls back to direct uploads
 * and the Vercel 4.5 MB request limit still applies.
 */

const MAX_BLOB_BYTES = 200 * 1024 * 1024;

export async function GET() {
  return NextResponse.json(
    { enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN) },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.toLowerCase().endsWith(".pdf")) {
          throw new Error("Only PDF files are supported");
        }
        return {
          allowedContentTypes: ["application/pdf", "application/x-pdf"],
          maximumSizeInBytes: MAX_BLOB_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
        };
      },
      onUploadCompleted: async () => {
        // Nothing to persist: the PDF API route deletes the blob after use.
      },
    });
    return NextResponse.json(jsonResponse);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload token failed" },
      { status: 400 }
    );
  }
}
