/**
 * The delivery status of a message we send. Declared in the shared wire contract
 * and mirrored by the Prisma `message_status` enum (`message-status.spec.ts`
 * pins the two). The connector moves the status forward once a message is
 * claimed.
 */
export type { MessageStatus } from "@pingo/shared-types";
export { MESSAGE_STATUSES } from "@pingo/shared-types";
