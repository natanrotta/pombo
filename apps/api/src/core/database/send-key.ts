import { ConflictError } from "@shared/error";

/** Only to undo a transaction whose idempotency key is taken. It never leaves
 *  the repository that throws it. */
export class KeyInUseError extends ConflictError {
  constructor() {
    super("The key is in use");
  }
}

/** Whether a send lost its key to another: one that this transaction saw, or
 *  a concurrent one that the unique index of the key stopped. */
export function isKeyInUse(error: unknown): boolean {
  if (error instanceof KeyInUseError) return true;
  // Its id is new and Meta's id comes later: nothing else of the row is unique.
  return (error as { code?: unknown } | null)?.code === "P2002";
}
