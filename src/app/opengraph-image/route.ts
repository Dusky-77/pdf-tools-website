import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { OG_IMAGE_VERSION } from "@/lib/discord-embed";

/**
 * Stable alias for the 1200×630 OG banner (`/og-banner.png` is the static
 * source). Serves the PNG directly with explicit image headers and cache
 * metadata so unfurlers that probe `/opengraph-image` still get the image.
 */
export async function GET() {
  try {
    const buffer = await fs.readFile(path.join(process.cwd(), "public", "og-banner.png"));
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(buffer.length),
        "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800",
        "X-OG-Banner-Version": OG_IMAGE_VERSION,
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, code: "OG_IMAGE_MISSING", error: "OG banner asset is missing." },
      { status: 404 }
    );
  }
}
