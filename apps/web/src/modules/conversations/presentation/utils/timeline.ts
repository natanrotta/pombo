import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";
import { dayKey } from "@/modules/conversations/presentation/utils/chatDates";
import type { PendingSend } from "@/modules/conversations/presentation/utils/pendingSend";

/** A line of the conversation: a stored message, or one written here that the
 *  chat does not have yet (`send`). */
export interface TimelineRow {
  /** Stable for the life of the line: a written message keeps its key once
   *  the chat has it, so its line never mounts again. */
  key: string;
  message: ChatMessage;
  send: PendingSend | null;
}

export interface TimelineEntry extends TimelineRow {
  /** The first of its day: the day goes above it. */
  startsDay: boolean;
  /** The first of a run of the same side and author: its corner is pointed,
   *  and some air goes above it. */
  isFirst: boolean;
  /** In a group, the author's name above the first of their run. */
  showAuthor: boolean;
}

const author = (message: ChatMessage): string | null =>
  message.fromMe ? null : message.senderName;

/**
 * Lays the lines out as the prototype groups them: a new day starts a run, and
 * so does a change of side or, in a group, of author.
 */
export function buildTimeline(
  rows: readonly TimelineRow[],
  isGroup: boolean,
): TimelineEntry[] {
  return rows.map((row, index) => {
    const previous = rows[index - 1]?.message;
    const { message } = row;
    const startsDay =
      previous === undefined ||
      dayKey(previous.sentAt) !== dayKey(message.sentAt);
    const isFirst =
      startsDay ||
      previous.fromMe !== message.fromMe ||
      (isGroup && author(previous) !== author(message));
    return {
      ...row,
      startsDay,
      isFirst,
      showAuthor: isGroup && isFirst && !message.fromMe,
    };
  });
}
