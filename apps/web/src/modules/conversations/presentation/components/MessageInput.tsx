import type { KeyboardEvent, ReactNode } from "react";
import { Box, Flex, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiSend } from "@/shared/components/icons";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";

interface MessageInputProps {
  text: string;
  onChange: (text: string) => void;
  onSend: () => void;
  canSend: boolean;
  maxLength: number;
  /** Nothing can be typed. What was typed stays. */
  disabled?: boolean;
  placeholder?: string;
  /** Other ways to answer, before the field. */
  actions?: ReactNode;
}

/** The field of a conversation. Enter sends, Shift+Enter breaks the line. */
export function MessageInput({
  text,
  onChange,
  onSend,
  canSend,
  maxLength,
  disabled = false,
  placeholder,
  actions,
}: MessageInputProps) {
  const { t } = useTranslation("conversations");

  const handleKeyDown = (event: KeyboardEvent) => {
    // Enter also confirms a word in some keyboards (IME): that is not a send.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    if (canSend) onSend();
  };

  return (
    <Flex align="flex-end" gap={2}>
      {actions}
      <Box flex="1" minW={0}>
        <TextAreaField
          aria-label={t("reply.label")}
          placeholder={placeholder ?? t("reply.placeholder")}
          rows={2}
          resize="none"
          maxLength={maxLength}
          disabled={disabled}
          value={text}
          onChange={onChange}
          onKeyDown={handleKeyDown}
        />
      </Box>
      <IconButton
        aria-label={t("reply.send")}
        disabled={!canSend}
        onClick={onSend}
      >
        <Icon>
          <FiSend />
        </Icon>
      </IconButton>
    </Flex>
  );
}
