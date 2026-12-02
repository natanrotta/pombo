/**
 * The delivery status of an outbox message. Declared in the shared wire contract
 * and mirrored by the Prisma `message_status` enum (`message-status.spec.ts`
 * pins the two). The enum still has `HELD`, from the approvals that no longer
 * exist: nothing writes it, and the migration that removed them settled every
 * row that had it. The connector moves the status forward once a message is
 * claimed.
 */
export type { MessageStatus } from "@pingo/shared-types";
export { MESSAGE_STATUSES } from "@pingo/shared-types";
