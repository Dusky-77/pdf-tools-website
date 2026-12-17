/**
 * Chunked streaming responses for the PDF API routes.
 *
 * Vercel Functions cap non-streamed responses at 4.5 MB. Returning a
 * ReadableStream lets large extraction JSON, SVG page sets and flattened PDFs
 * reach the browser without hitting that limit.
 */

const TEXT_CHUNK = 64 * 1024;
const BINARY_CHUNK = 256 * 1024;

function streamFromBytes(
  bytes: Uint8Array,
  chunkSize: number,
  contentType: string,
  init?: ResponseInit
): Response {
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, bytes.byteLength);
      // Copy the slice so the chunk is independent of the backing buffer.
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
    },
  });
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", contentType);
  return new Response(stream, { ...init, headers });
}

export function streamText(text: string, contentType: string, init?: ResponseInit): Response {
  const bytes = new TextEncoder().encode(text);
  return streamFromBytes(bytes, TEXT_CHUNK, contentType, init);
}

export function streamJson(value: unknown, init?: ResponseInit): Response {
  return streamText(JSON.stringify(value), "application/json", init);
}

export function streamBinary(
  bytes: Uint8Array,
  contentType: string,
  init?: ResponseInit
): Response {
  return streamFromBytes(bytes, BINARY_CHUNK, contentType, init);
}
