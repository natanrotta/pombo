import type { Readable } from "node:stream";

/** Reads a stream whole, unless it is longer than `maxBytes`: then it stops
 *  reading, destroys the stream and returns null. */
export async function readLimited(
  body: Readable,
  maxBytes: number,
): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) {
      body.destroy();
      return null;
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, size);
}
