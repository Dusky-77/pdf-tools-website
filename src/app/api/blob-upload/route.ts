import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

/**
 * Vercel Blob client-upload endpoint (presigned / OIDC-compatible).
 *
 * GET  /api/blob-upload -> { enabled, runtime, auth } so the UI knows whether
 *                          direct browser uploads to Blob are available.
 * POST /api/blob-upload -> issues presigned upload URLs for the browser.
 *
 * Works with both ways a Blob store can be connected to a Vercel project:
 *  - OIDC (the dashboard default): BLOB_STORE_ID + VERCEL_OIDC_TOKEN.
 *  - Legacy read-write token: BLOB_READ_WRITE_TOKEN.
 *
 * The older `handleUpload` / client-token flow only accepts a read-write token,
 * which is why a store created with the default OIDC connection previously made
 * this endpoint report `{ enabled: false }`. `issueSignedToken` +
 * `handleUploadPresigned` authenticate through the SDK's normal credential
 * resolution, so no read-write token checkbox is needed.
 */

const MAX_BLOB_BYTES = 200 * 1024 * 1024;
const TOKEN_TTL_MS = 60 * 60 * 1000;

/**
 * `handleUploadPresigned` insists on a webhook public key even when no
 * `onUploadCompleted` callback is registered (we do not register one, so no
 * callback URL is ever attached to the presigned upload). Real Vercel Blob
 * connections provide BLOB_WEBHOOK_PUBLIC_KEY; if it is absent we pass a
 * syntactically valid placeholder that is never used to verify anything.
 */
const PLACEHOLDER_WEBHOOK_KEY =
  "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n-----END PUBLIC KEY-----\n";

type BlobAuthMode = "oidc" | "token" | "none";

function blobAuthMode(): BlobAuthMode {
  if (process.env.BLOB_READ_WRITE_TOKEN) return "token";
  if (process.env.BLOB_STORE_ID) return "oidc";
  return "none";
}

/**
 * Actually try to mint a signed token so `enabled` reflects usable
 * credentials, not just the presence of BLOB_STORE_ID. Under the Container
 * preset Vercel sets BLOB_STORE_ID but does not inject an OIDC token, so an
 * OIDC-only connection must report disabled with the real reason.
 */
async function probeCredentials(): Promise<{ enabled: boolean; reason?: string }> {
  if (blobAuthMode() === "none") {
    return { enabled: false, reason: "No Vercel Blob store is connected to this project." };
  }
  try {
    await issueSignedToken({
      pathname: "pdf-tools/probe.pdf",
      operations: ["put"],
      maximumSizeInBytes: 1024,
      validUntil: Date.now() + 5 * 60 * 1000,
    });
    return { enabled: true };
  } catch (error) {
    return {
      enabled: false,
      reason: error instanceof Error ? error.message : "Blob credentials check failed",
    };
  }
}

export async function GET() {
  const auth = blobAuthMode();
  const probe = await probeCredentials();
  return NextResponse.json(
    {
      enabled: probe.enabled,
      auth,
      runtime: process.env.VERCEL ? "vercel" : "local",
      ...(probe.reason ? { reason: probe.reason } : {}),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

function validPdfPathname(pathname: string): boolean {
  if (!pathname || pathname.length > 240) return false;
  if (!pathname.toLowerCase().endsWith(".pdf")) return false;
  if (pathname.includes("..") || pathname.includes("//")) return false;
  if (/[\x00-\x1f<>:"|?*\\]/.test(pathname)) return false;
  return true;
}

export async function POST(request: Request) {
  let body: HandleUploadPresignedBody;
  try {
    body = (await request.json()) as HandleUploadPresignedBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const jsonResponse = await handleUploadPresigned({
      body,
      request,
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || PLACEHOLDER_WEBHOOK_KEY,
      getSignedToken: async (pathname) => {
        if (!validPdfPathname(pathname)) {
          throw new Error("Only PDF files under pdf-tools/ can be uploaded");
        }
        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
          allowedContentTypes: ["application/pdf", "application/x-pdf"],
          maximumSizeInBytes: MAX_BLOB_BYTES,
          validUntil: Date.now() + TOKEN_TTL_MS,
        });
        return {
          token,
          urlOptions: {
            allowedContentTypes: ["application/pdf", "application/x-pdf"],
            maximumSizeInBytes: MAX_BLOB_BYTES,
            addRandomSuffix: true,
            allowOverwrite: false,
            validUntil: Date.now() + 15 * 60 * 1000,
          },
        };
      },
    });
    return NextResponse.json(jsonResponse, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload token failed";
    const status =
      /No blob credentials|No read-write token|store id|storeId/i.test(message) ? 503 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
