/** How many first bytes `matchesMimeType` looks at. */
export const SNIFF_BYTES = 512;

const startsWith = (head: Buffer, bytes: number[], at = 0): boolean =>
  head.length >= at + bytes.length &&
  bytes.every((byte, index) => head[at + index] === byte);

const ascii = (text: string): number[] =>
  [...text].map((char) => char.charCodeAt(0));

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP = [0x50, 0x4b, 0x03, 0x04];

/** The ISO media files (mp4, 3gp, m4a) say `ftyp` after their first box size. */
const isIsoMedia = (head: Buffer): boolean =>
  startsWith(head, ascii("ftyp"), 4);

/** An older QuickTime file starts straight with one of its atoms. */
const QUICKTIME_ATOMS = ["moov", "mdat", "wide", "free", "skip", "pnot"];

/** RIFF holds WebP, WAVE and AVI: its kind is at byte 8. */
const isRiff = (head: Buffer, kind: string): boolean =>
  startsWith(head, ascii("RIFF")) && startsWith(head, ascii(kind), 8);

const isWave = (head: Buffer): boolean => isRiff(head, "WAVE");

const SIGNATURES: Record<string, (head: Buffer) => boolean> = {
  "image/jpeg": (head) => startsWith(head, [0xff, 0xd8, 0xff]),
  "image/png": (head) =>
    startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/webp": (head) => isRiff(head, "WEBP"),
  "image/gif": (head) =>
    startsWith(head, ascii("GIF87a")) || startsWith(head, ascii("GIF89a")),
  "video/mp4": isIsoMedia,
  "video/3gpp": isIsoMedia,
  "video/quicktime": (head) =>
    isIsoMedia(head) ||
    QUICKTIME_ATOMS.some((atom) => startsWith(head, ascii(atom), 4)),
  // Matroska's EBML header.
  "video/webm": (head) => startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]),
  "video/ogg": (head) => startsWith(head, ascii("OggS")),
  "video/x-msvideo": (head) => isRiff(head, "AVI "),
  "audio/mp4": isIsoMedia,
  "audio/x-m4a": isIsoMedia,
  "audio/wav": isWave,
  "audio/x-wav": isWave,
  "audio/ogg": (head) => startsWith(head, ascii("OggS")),
  "audio/amr": (head) => startsWith(head, ascii("#!AMR")),
  // With an ID3 tag, or straight from the first frame.
  "audio/mpeg": (head) =>
    startsWith(head, ascii("ID3")) ||
    (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0),
  // ADTS frames, or the rare ADIF header.
  "audio/aac": (head) =>
    startsWith(head, ascii("ADIF")) ||
    (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xf6) === 0xf0),
  "application/pdf": (head) => startsWith(head, ascii("%PDF-")),
  "application/msword": (head) => startsWith(head, OLE),
  "application/vnd.ms-excel": (head) => startsWith(head, OLE),
  "application/vnd.ms-powerpoint": (head) => startsWith(head, OLE),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (
    head,
  ) => startsWith(head, ZIP),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": (head) =>
    startsWith(head, ZIP),
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": (
    head,
  ) => startsWith(head, ZIP),
  // Text has no NUL byte.
  "text/plain": (head) => head.length > 0 && !head.includes(0),
};

/**
 * Whether the first bytes of a file look like the type its sender declared.
 * A type without a known signature never matches: the caller lists only the
 * types it accepts. It does not prove the file is valid, only that it is not
 * another kind of file renamed.
 */
export function matchesMimeType(head: Buffer, mimeType: string): boolean {
  return SIGNATURES[mimeType]?.(head) ?? false;
}
