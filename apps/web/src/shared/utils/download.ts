/** Trigger a browser download of `data` serialized as a JSON file. */
export function downloadJson(filename: string, data: unknown): void {
  downloadBlob(
    filename,
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
}

/**
 * Trigger a browser download of a file already in memory. Uses an object URL +
 * a synthetic anchor click, revoking the URL afterwards so the blob is not
 * leaked.
 */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
