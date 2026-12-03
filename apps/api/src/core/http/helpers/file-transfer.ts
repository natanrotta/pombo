import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import type { Request, Response } from "express";
import { BadRequestError } from "@shared/error";

/** A request whose body is the file itself, which nobody has read yet. */
export function readUpload(req: Request): {
  body: Readable;
  contentType: string;
  fileName: string;
  sizeBytes: number;
} {
  return {
    body: req,
    contentType: req.header("content-type") ?? "",
    fileName: readFileName(req.header("x-file-name")),
    sizeBytes: Number(req.header("content-length") ?? 0),
  };
}

/** Control and format characters (NUL, a right-to-left override that shows
 *  `fdp.exe` as `exe.pdf`) and path separators. */
const UNSAFE_IN_NAME = /[\p{C}/\\]/gu;

function readFileName(header: string | undefined): string {
  let name: string;
  try {
    name = decodeURIComponent(header ?? "");
  } catch {
    throw new BadRequestError("The X-File-Name header must be URL-encoded");
  }
  // By character: half of an emoji cannot be encoded again.
  const clean = [...name.replace(UNSAFE_IN_NAME, "")].slice(0, 240).join("");
  return clean.trim() || "file";
}

/**
 * Writes a file that a stranger sent. The browser must never interpret it as a
 * page of ours: it is always a download, whatever it claims to be.
 */
export async function streamDownload(
  res: Response,
  { body, fileName }: { body: Readable; fileName: string | null },
  /** A picture shown inside a page may stay this long in the browser. */
  { maxAgeSeconds = 0 }: { maxAgeSeconds?: number } = {},
): Promise<void> {
  res.status(200).set({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName ?? "media")}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control":
      maxAgeSeconds > 0
        ? `private, max-age=${maxAgeSeconds}`
        : "private, no-store",
  });
  try {
    await pipeline(body, res);
  } catch {
    // The headers are gone, so there is no error to answer with: the connection
    // is cut, and whoever downloads sees that it is not complete.
    res.destroy();
  }
}
