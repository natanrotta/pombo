import type { Prisma } from "@generated/prisma/client";

/**
 * `message.created_at` is when a message was stored, and never the start of
 * its transaction, which is what the column's default (`now()`) gives.
 * `replies` compares it with when a chat was announced or dismissed
 * (`chat.announced_at`, `chat.dismissed_at`), with the chat locked: a message
 * whose transaction began before that, and that was stored after it, would be
 * taken as already announced or dismissed. So every insert of a `message`
 * writes it, after the chat is locked: `clock_timestamp()` in its SQL, or
 * `storedAt` for an insert through the Prisma client. The
 * connector does the same (`insertMessage`, in
 * `apps/connector/internal/db/messages.go`).
 */
export async function storedAt(tx: Prisma.TransactionClient): Promise<Date> {
  const [row] = await tx.$queryRaw<{ at: Date }[]>`
    SELECT clock_timestamp()::timestamp(3) AS at`;
  return row!.at;
}
