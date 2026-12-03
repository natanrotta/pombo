import type { OfficialMessageContent } from "@/modules/official";
import type {
  ChannelMessageRequest,
  PreviewContent,
} from "@/modules/messaging";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

/** What a send carries: a message of any channel (the unified route), or an
 *  official template (Meta's route, with the header Meta already has). */
export type SendRequest =
  | {
      kind: "channel";
      message: ChannelMessageRequest;
      /** The message of the chat it quotes. */
      replyToMessageId?: string;
    }
  | { kind: "template"; message: OfficialMessageContent };

/**
 * Where a message written here is, until the chat has it:
 * - `posting`: on its way to the API, or waiting for the one before it;
 * - `accepted`: the API took it, and the chat does not show it yet;
 * - `refused`: the API said no; nothing was sent;
 * - `unknown`: there was no answer, so it may have been sent;
 * - `failed`: the API took it, and the channel did not deliver it.
 */
export type SendPhase =
  "posting" | "accepted" | "refused" | "unknown" | "failed";

/** A message written here, until the same message comes from the API. */
export interface PendingSend {
  /** The key of its row, for its whole life. */
  key: string;
  /** However many times it is tried with this key, it goes out once. The
   *  row's key, until the channel fails what the API took: then it is sent
   *  again as a new message. */
  idempotencyKey: string;
  request: SendRequest;
  /** How its bubble looks, before the chat has it. */
  preview: PreviewContent;
  /** The chosen file in this browser, for the bubble. */
  localSrc: string | null;
  sentAt: string;
  phase: SendPhase;
  /** The id of the stored message, once the API took it. */
  messageId: string | null;
  /** A try had no answer. From then on, few refusals prove that it was not
   *  sent. */
  hadUnansweredTry: boolean;
  /** The code of the refusal, to word why. */
  errorCode: string | null;
}

const FAILED_PHASES = new Set<SendPhase>(["refused", "unknown", "failed"]);

export const hasFailed = (send: PendingSend): boolean =>
  FAILED_PHASES.has(send.phase);

/** The bubble of a send, as a message of the chat: ours, with a clock until
 *  it is stored, or failed. */
export function pendingMessage(
  send: PendingSend,
  chat: Pick<Chat, "id" | "jid">,
): ChatMessage {
  return {
    id: send.key,
    chatId: chat.id,
    chatJid: chat.jid,
    waMessageId: null,
    senderName: null,
    fromMe: true,
    status: hasFailed(send) ? "FAILED" : "PENDING",
    type: send.preview.type,
    content: send.preview.content,
    source: "dashboard",
    sentAt: send.sentAt,
    deliveredAt: null,
    readAt: null,
    playedAt: null,
    failedAt: null,
    error: null,
    editedAt: null,
    deletedAt: null,
    deletedScope: null,
    reactions: [],
    media: null,
  };
}
