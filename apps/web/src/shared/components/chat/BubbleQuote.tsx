import { chakra } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";

export interface BubbleQuoteData {
  /** Who wrote the quoted message; ours shows as "Você". Unknown: no name. */
  author?: string | null;
  /** A line of it: its text, or what it was ("Foto", "Áudio"). */
  text: string;
  fromMe: boolean;
  /** Goes to the quoted message, when the conversation has it loaded. */
  onOpen?: () => void;
  /** In place of the author's name ("Respondendo a Ana", over the
   *  composer). */
  label?: string;
}

/**
 * The message a bubble answers (`.bq`): a tinted box with a bar on its start
 * edge, green for ours and violet for theirs, cut to one line. When the
 * quoted message is loaded it is a button that goes to it.
 */
export function BubbleQuote({
  author,
  text,
  fromMe,
  onOpen,
  label,
}: BubbleQuoteData) {
  const { t } = useTranslation("common");
  const tone = fromMe ? "chat.quote-me" : "chat.quote-them";
  const who = label ?? (fromMe ? t("chat.you") : author);

  const body = (
    <>
      {who ? (
        <chakra.span fontSize="xs" fontWeight="600" color={tone}>
          {who}
        </chakra.span>
      ) : null}
      <chakra.span fontSize="xs" color="text.secondary" truncate maxW="420px">
        {text}
      </chakra.span>
    </>
  );

  const style = {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: "1px",
    mx: "-1",
    mt: "0.5",
    mb: "5px",
    ps: "2.5",
    pe: "9px",
    pt: "5px",
    pb: "1.5",
    borderRadius: "md",
    bg: "chat.wash",
    borderStartWidth: "3px",
    borderStartColor: tone,
    minW: 0,
    textAlign: "start",
  } as const;

  if (!onOpen) {
    return (
      <chakra.span data-cy="bubble-quote" {...style}>
        {body}
      </chakra.span>
    );
  }

  return (
    <chakra.button
      type="button"
      data-cy="bubble-quote"
      onClick={onOpen}
      aria-label={
        fromMe
          ? t("chat.quoteOpen.own", { text })
          : author
            ? t("chat.quoteOpen.named", { author, text })
            : t("chat.quoteOpen.unnamed", { text })
      }
      {...style}
      w="calc(100% + 8px)"
      cursor="pointer"
      transition="background-color 150ms ease"
      _hover={{ bg: "bg.hover" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.brand",
        outlineOffset: "2px",
      }}
    >
      {body}
    </chakra.button>
  );
}
