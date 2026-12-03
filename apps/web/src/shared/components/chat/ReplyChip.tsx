import { chakra, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiX } from "@/shared/components/icons";
import { BubbleQuote } from "./BubbleQuote";

interface ReplyChipProps {
  /** Who wrote the message being answered; unknown: no name. */
  author: string | null;
  /** A line of it: its text, or what it was ("Foto"). */
  text: string;
  fromMe: boolean;
  onCancel: () => void;
}

/**
 * "Respondendo a…" over the composer (`.rbar`): the quote the next message
 * carries, in the look it will have in the bubble, and a button that drops
 * it.
 */
export function ReplyChip({ author, text, fromMe, onCancel }: ReplyChipProps) {
  const { t } = useTranslation("common");
  const label = fromMe
    ? t("chat.reply.toYou")
    : author
      ? t("chat.reply.to", { name: author })
      : t("chat.reply.toMessage");

  return (
    <chakra.div
      data-cy="reply-chip"
      display="flex"
      alignItems="center"
      gap="2"
      ps="2.5"
      pe="2"
      pt="2"
    >
      <chakra.div flex="1" minW={0} display="flex" flexDirection="column">
        <BubbleQuote label={label} text={text} fromMe={fromMe} />
      </chakra.div>
      <IconButton
        variant={"quiet" as "ghost"}
        size="2xs"
        aria-label={t("chat.reply.cancel")}
        onClick={onCancel}
        data-cy="reply-chip-cancel"
      >
        <Icon>
          <FiX />
        </Icon>
      </IconButton>
    </chakra.div>
  );
}
