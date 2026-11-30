/**
 * Encrypts a secret at rest. `context` (an owner id) is authenticated with the
 * value: what was sealed for one owner does not open for another.
 */
export interface IContentCipher {
  seal(context: string, plaintext: string): string;
  /** `null` when the value was tampered with, belongs to another context or was
   *  sealed with another key. */
  open(context: string, value: string): string | null;
  /** A keyed hash, to compare contents without storing them. */
  fingerprint(value: string): string;
}
