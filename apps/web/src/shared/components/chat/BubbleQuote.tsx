import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCornerUpLeft } from "@/shared/components/icons";

export interface BubbleQuoteData {
  /** Who wrote the quoted message; ours shows as "Você". Unknown: no name. */
  author?: string | null;
  /** A line of it: its text, or what it was ("Foto", "Áudio"). */
  text: string;
  fromMe: boolean;
  /** Goes to the quoted message, when the conversation has it loaded. */
  onOpen?: () => void;
  /** In place of the author's name ("Respondendo a Ana", over the
   *  composer; "Você respondeu a Ana" on Instagram). */
  label?: string;
}

interface BubbleQuoteProps extends BubbleQuoteData {
  /** `whatsapp`: inside the bubble, a tinted box with a bar. `instagram`:
   *  above the bubble, as the Direct draws it: who answered whom, then the
   *  quoted line in a faded pill. */
  variant?: "whatsapp" | "instagram";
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
  variant = "whatsapp",
}: BubbleQuoteProps) {
  const { t } = useTranslation("common");
  const tone = fromMe ? "chat.quote-me" : "chat.quote-them";
  const who = label ?? (fromMe ? t("chat.you") : author);
  const openLabel = fromMe
    ? t("chat.quoteOpen.own", { text })
    : author
      ? t("chat.quoteOpen.named", { author, text })
      : t("chat.quoteOpen.unnamed", { text });

  if (variant === "instagram") {
    const pill = {
      display: "block",
      maxW: "280px",
      px: "3",
      py: "1.5",
      borderRadius: "14px",
      bg: "chat.wash",
      color: "text.secondary",
      fontSize: "xs",
      textAlign: "start",
      lineClamp: 2,
      overflowWrap: "anywhere",
    } as const;
    return (
      <chakra.span
        data-cy="bubble-quote"
        data-variant="instagram"
        display="flex"
        flexDirection="column"
        alignItems="inherit"
        gap="1"
        mb="1"
        maxW="full"
      >
        {who ? (
          <chakra.span
            display="inline-flex"
            alignItems="center"
            gap="1"
            fontSize="2xs"
            color="chat.meta"
          >
            <Icon boxSize="3" aria-hidden>
              <FiCornerUpLeft />
            </Icon>
            {who}
          </chakra.span>
        ) : null}
        {onOpen ? (
          <chakra.button
            type="button"
            onClick={onOpen}
            aria-label={openLabel}
            {...pill}
            cursor="pointer"
            _hover={{ bg: "bg.hover" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
              outlineOffset: "2px",
            }}
          >
            {text}
          </chakra.button>
        ) : (
          <chakra.span {...pill}>{text}</chakra.span>
        )}
      </chakra.span>
    );
  }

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
      aria-label={openLabel}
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
