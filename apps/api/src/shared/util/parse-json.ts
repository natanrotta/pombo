/** Null for what is not JSON, so that one bad row never breaks a list. */
export function parseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
