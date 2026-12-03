import { MESSAGE_STATUSES, type MessageStatus } from "@pingo/shared-types";

/** How far each state of a message we sent is. The two that are missing never
 *  change by themselves. */
export const STATUS_RANK: Record<MessageStatus, number> = {
  PENDING: 0,
  SENDING: 1,
  UNCERTAIN: 1,
  SERVER_ACK: 2,
  DELIVERY_ACK: 3,
  READ: 4,
  PLAYED: 5,
  FAILED: 0,
};

/** A status only moves forward. A message that was delivered did not fail,
 *  whatever comes later; one that failed only leaves that state when somebody
 *  got it. */
export function canMoveStatus(from: MessageStatus, to: MessageStatus): boolean {
  if (to === "FAILED") {
    return from !== "FAILED" && STATUS_RANK[from] < STATUS_RANK.DELIVERY_ACK;
  }
  if (from === "FAILED") return STATUS_RANK[to] >= STATUS_RANK.DELIVERY_ACK;
  return STATUS_RANK[to] > STATUS_RANK[from];
}

/** Every status that may move to `to`. */
export const statusesBefore = (to: MessageStatus): MessageStatus[] =>
  MESSAGE_STATUSES.filter((from) => canMoveStatus(from, to));
