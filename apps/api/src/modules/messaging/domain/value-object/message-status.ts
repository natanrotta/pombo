/**
 * The delivery status of an outbox message. Declared in the shared wire contract
 * and mirrored by the Prisma `message_status` enum (`message-status.spec.ts`
 * pins the two). The connector moves it forward once a message is claimed; the
 * API only decides about HELD, UNCERTAIN and FAILED ones.
 */
export type { MessageStatus } from "@pingo/shared-types";
export { MESSAGE_STATUSES } from "@pingo/shared-types";
