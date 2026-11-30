import { randomUUID } from "node:crypto";
import type { Prisma } from "@generated/prisma/client";
import type { QueueFailure } from "@shared/provider/queue-provider.interface";

/**
 * Saves a failure in the dead letters, in the transaction that marks its row as
 * failed. One row per unit of work: failing again opens the same one.
 *
 * False when this failure is not new. Redis still has the job after it was
 * queued again, and reading it must not undo that: then nothing may change.
 */
export async function recordDeadLetter(
  tx: Prisma.TransactionClient,
  failure: QueueFailure<unknown>,
): Promise<boolean> {
  const changed = await tx.$executeRaw`
    INSERT INTO queue_dead_letter
      (id, queue, job_id, data, error_kind, error_message, attempts,
       first_failed_at, last_failed_at)
    VALUES
      (${randomUUID()}, ${failure.queue}, ${failure.key},
       ${JSON.stringify(failure.data)}::jsonb, ${failure.errorKind},
       ${failure.errorMessage}, ${failure.attempts},
       ${failure.failedAt}, ${failure.failedAt})
    ON CONFLICT (queue, job_id) DO UPDATE SET
      status = 'OPEN',
      error_kind = EXCLUDED.error_kind,
      error_message = EXCLUDED.error_message,
      attempts = EXCLUDED.attempts,
      last_failed_at = EXCLUDED.last_failed_at,
      resolved_at = NULL,
      resolution_note = NULL
    WHERE queue_dead_letter.last_failed_at < EXCLUDED.last_failed_at`;
  return changed > 0;
}
