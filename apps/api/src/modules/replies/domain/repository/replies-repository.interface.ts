import type { DeviceEventPayloads, DeviceType } from "@pingo/shared-types";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";

/** When to look, and from when a message counts. Each type of device has its own
 *  rules, so the caller says which one it is. */
export interface WaitingWindow {
  type: DeviceType;
  since: Date;
  now: Date;
}

/** The chats that have messages not announced yet. */
export interface UnannouncedSummary {
  chats: number;
  /** When the oldest of those messages was sent. */
  waitingSince: Date;
}

export interface ListWaitingFilter extends WaitingWindow {
  /** Phones (digits), or chat JIDs (ids, in an official device). Empty means
   *  anyone. */
  allowedRecipients: string[];
  limit: number;
  messagesPerChat: number;
  /** Keeps the returned chats for the caller until then; null only looks. */
  reserveUntil: Date | null;
}

export interface WaitingChat {
  chat: Chat;
  /** When its first unanswered message was sent. */
  waitingSince: Date;
  newMessages: number;
  /** Its newest messages, oldest first, without the reactions. */
  messageIds: string[];
  /** The newest of the ones that wait for an answer. */
  newMessageIds: string[];
}

export interface WaitingChatsPage {
  chats: WaitingChat[];
  /** There are more that nobody reserved. */
  hasMore: boolean;
}

/**
 * The chats that wait for an answer, private or group. A message waits when the
 * other side sent it, it is not a reaction, nobody dismissed it, and nothing of
 * ours covers it:
 * - something typed on the phone covers what was sent before it;
 * - a Pingo message covers what was stored before it was ACCEPTED, not before it
 *   left: whoever wrote it had seen nothing newer. It counts while it waits for
 *   its turn or for approval, and stops counting if it fails or expires.
 *
 * In an official device there is no phone to type on, so only the second rule
 * applies, over the stored messages. What somebody sends with another system
 * on the same number is unknown. A chat whose 24 h window is closed still
 * waits, but comes last: an agent cannot answer it with a text, and it must not
 * hide the ones it can answer.
 *
 * The CALLER must have resolved `deviceId` with
 * `IDevicesRepository.findById(accountId, deviceId)`, except on the
 * system-triggered methods.
 */
export interface IRepliesRepository {
  /**
   * The longest wait first, with the closed windows last, and without the chats
   * somebody reserved. Looking and reserving are one step, so two agents never
   * get the same chat. What is reserved counts as announced: it already reached
   * an agent.
   */
  listWaiting(
    deviceId: string,
    filter: ListWaitingFilter,
  ): Promise<WaitingChatsPage>;
  /** Takes off the list what the chat had up to `lastMessageId`. Returns how
   *  many messages. */
  dismiss(
    deviceId: string,
    chatId: string,
    lastMessageId: string,
    window: WaitingWindow,
  ): Promise<number>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /**
   * Asks `decide` whether to announce the chats that nobody reserved. If so, it
   * marks their messages and adds the event to the log, in one transaction: each
   * message is announced at most once, even with several API processes.
   */
  announce(
    deviceId: string,
    window: WaitingWindow,
    decide: (
      summary: UnannouncedSummary,
    ) => DeviceEventPayloads["chats.waiting"] | null,
  ): Promise<boolean>;
  purge(before: Date): Promise<number>;
}
