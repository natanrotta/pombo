/** Whether a file of Meta's CDN can be shown as a picture inside a bubble. A
 *  video, a sound or a page is not; Meta's CDN sometimes does not say. */
export const isPicture = (mimeType: string): boolean => {
  const base = mimeType.split(";")[0]!.trim().toLowerCase();
  return base.startsWith("image/") || base === "application/octet-stream";
};
