import { useState, type KeyboardEvent } from "react";
import { Box, Flex, Icon, IconButton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiSend } from "@/shared/components/icons";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { Notice } from "@/shared/components/ui/Notice";
import type { DeviceStatus } from "@/modules/devices";

/** The connection comes back by itself or with one click, and the queue goes
 *  out then. In any other state the message would only expire. */
const QUEUES = new Set<DeviceStatus>(["CONNECTING", "DISCONNECTED"]);

interface ReplyComposerProps {
  deviceStatus: DeviceStatus;
  onSend: (text: string) => void;
}

/** Writes to the conversation. Enter sends, Shift+Enter breaks the line. The
 *  field is free at once for the next message, as in WhatsApp. */
export function ReplyComposer({ deviceStatus, onSend }: ReplyComposerProps) {
  const { t } = useTranslation("conversations");
  const [text, setText] = useState("");
  const message = text.trim();
  const isConnected = deviceStatus === "CONNECTED";
  const isBlocked = !isConnected && !QUEUES.has(deviceStatus);

  const handleSend = () => {
    if (!message || isBlocked) return;
    onSend(message);
    setText("");
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    // Enter also confirms a word in some keyboards (IME): that is not a send.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    handleSend();
  };

  return (
    <Stack gap={2} p={3} borderTopWidth="1px" borderColor="border.subtle">
      {!isConnected && (
        <Notice tone={isBlocked ? "warning" : "info"}>
          {t(isBlocked ? "reply.blocked" : "reply.queued")}
        </Notice>
      )}
      <Flex align="flex-end" gap={2}>
        <Box flex="1">
          <TextAreaField
            aria-label={t("reply.label")}
            placeholder={t("reply.placeholder")}
            rows={2}
            resize="none"
            maxLength={4096}
            value={text}
            onChange={setText}
            onKeyDown={handleKeyDown}
          />
        </Box>
        <IconButton
          aria-label={t("reply.send")}
          disabled={!message || isBlocked}
          onClick={handleSend}
        >
          <Icon>
            <FiSend />
          </Icon>
        </IconButton>
      </Flex>
    </Stack>
  );
}
