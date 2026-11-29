/** What the page may show inside itself. Anything else, such as HTML or SVG, is
 *  only downloaded: the sender chose the type, and those can run scripts. */
const PREVIEWS = new Map<string, "image" | "audio">([
  ["image/jpeg", "image"],
  ["image/png", "image"],
  ["image/webp", "image"],
  ["image/gif", "image"],
  ["audio/ogg", "audio"],
  ["audio/mpeg", "audio"],
  ["audio/mp4", "audio"],
  ["audio/aac", "audio"],
]);

export interface MediaPreview {
  kind: "image" | "audio";
  mimeType: string;
}

export function mediaPreview(
  mimeType: string | undefined,
): MediaPreview | null {
  const base = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  const kind = PREVIEWS.get(base);
  return kind ? { kind, mimeType: base } : null;
}
