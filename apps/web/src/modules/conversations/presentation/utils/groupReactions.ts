import type { MessageReactionDTO } from "@pingo/shared-types";

export interface ReactionGroup {
  emoji: string;
  names: string[];
  /** One of them is ours. */
  hasMine: boolean;
}

/** One chip per emoji, in the order each one first appeared. */
export function groupReactions(
  reactions: MessageReactionDTO[],
  you: string,
  someone: string,
): ReactionGroup[] {
  const groups = new Map<string, ReactionGroup>();
  for (const { emoji, fromMe, senderName } of reactions) {
    const group = groups.get(emoji) ?? { emoji, names: [], hasMine: false };
    group.names.push(fromMe ? you : (senderName ?? someone));
    group.hasMine ||= fromMe;
    groups.set(emoji, group);
  }
  return [...groups.values()];
}
