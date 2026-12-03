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
  /** The line it answers (`quotedWaMessageId`): found among the lines
   *  loaded, or `null` when it answers one that is not loaded. Absent when it
   *  answers nothing. */
  quoted?: TimelineRow | null;
}

const author = (message: ChatMessage): string | null =>
  message.fromMe ? null : message.senderName;

/**
 * Lays the lines out as the prototype groups them: a new day starts a run, and
 * so does a change of side or, in a group, of author. A line that answers
 * another one finds it by WhatsApp's id.
 */
export function buildTimeline(
  rows: readonly TimelineRow[],
  isGroup: boolean,
): TimelineEntry[] {
  const byProviderId = new Map<string, TimelineRow>();
  for (const row of rows) {
    if (row.message.waMessageId) byProviderId.set(row.message.waMessageId, row);
  }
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
    const quotedId = message.content?.quotedWaMessageId;
    return {
      ...row,
      startsDay,
      isFirst,
      showAuthor: isGroup && isFirst && !message.fromMe,
      ...(quotedId && {
        quoted: byProviderId.get(quotedId) ?? null,
      }),
    };
  });
}
