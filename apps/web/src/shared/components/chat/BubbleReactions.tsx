import { chakra } from "@chakra-ui/react";
import type { MessageReactionDTO } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";

interface BubbleReactionsProps {
  reactions: MessageReactionDTO[];
  /** The side of the bubble: the chip hangs from its outer corner. */
  fromMe: boolean;
}

/** The emojis in the order they first came, each with how many sent it. */
function groupReactions(reactions: MessageReactionDTO[]) {
  const groups = new Map<
    string,
    { emoji: string; count: number; names: string[] }
  >();
  for (const reaction of reactions) {
    const group = groups.get(reaction.emoji) ?? {
      emoji: reaction.emoji,
      count: 0,
      names: [],
    };
    group.count += 1;
    if (reaction.senderName) group.names.push(reaction.senderName);
    groups.set(reaction.emoji, group);
  }
  return [...groups.values()];
}

/**
 * The reactions to a message (`.rxc`): a small chip that overlaps the bottom
 * edge of the bubble, ringed in the wall's color so it reads as stuck on.
 * It pops in once, and not at all with reduced motion.
 */
export function BubbleReactions({ reactions, fromMe }: BubbleReactionsProps) {
  const { t } = useTranslation("common");
  if (reactions.length === 0) return null;

  const groups = groupReactions(reactions);
  const summary = groups
    .map((group) =>
      group.count > 1 ? `${group.emoji} ${group.count}` : group.emoji,
    )
    .join(" ");
  const names = groups.flatMap((group) => group.names).join(", ");

  return (
    <chakra.span
      data-cy="bubble-reactions"
      role="img"
      aria-label={t("chat.reactions", { list: summary })}
      title={names || undefined}
      position="absolute"
      bottom="-13px"
      {...(fromMe ? { insetEnd: "2.5" } : { insetStart: "2.5" })}
      display="inline-flex"
      alignItems="center"
      gap="1"
      h="22px"
      minW="26px"
      px="1.5"
      borderRadius="full"
      bg="chat.in"
      fontSize="sm"
      lineHeight="1"
      boxShadow="0 0 0 1.5px {colors.chat.bg}, {shadows.xs}"
      animation="pingo-reaction-pop 350ms {easings.spring}"
    >
      {groups.map((group) => (
        <chakra.span
          key={group.emoji}
          display="inline-flex"
          alignItems="center"
          gap="0.5"
        >
          <chakra.span aria-hidden>{group.emoji}</chakra.span>
          {group.count > 1 ? (
            <chakra.span
              aria-hidden
              fontSize="2xs"
              color="chat.meta"
              fontVariantNumeric="tabular-nums"
            >
              {group.count}
            </chakra.span>
          ) : null}
        </chakra.span>
      ))}
    </chakra.span>
  );
}
