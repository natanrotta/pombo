import type { MessageStatus } from "@pingo/shared-types";

/** How far an answer got, in the words of the comments screen. */
export type ReplyPhase = "sending" | "sent" | "uncertain" | "failed";

const PHASES: Record<MessageStatus, ReplyPhase> = {
  HELD: "sending",
  PENDING: "sending",
  SENDING: "sending",
  UNCERTAIN: "uncertain",
  SERVER_ACK: "sent",
  DELIVERY_ACK: "sent",
  READ: "sent",
  PLAYED: "sent",
  FAILED: "failed",
};

export const replyPhase = (status: MessageStatus): ReplyPhase => PHASES[status];
