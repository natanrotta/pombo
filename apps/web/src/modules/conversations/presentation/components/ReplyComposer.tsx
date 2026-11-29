import { useRef, useState, type KeyboardEvent } from "react";
import { Box, Flex, Icon, IconButton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiSend } from "@/shared/components/icons";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { Notice } from "@/shared/components/ui/Notice";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { useSendMessage } from "@/modules/messaging";
import type { DeviceStatus } from "@/modules/devices";
import type { Reply } from "@/modules/conversations/presentation/components/PendingReply";

/** The connection comes back by itself or with one click, and the queue goes
 *  out then. In any other state the message would only expire. */
const QUEUES = new Set<DeviceStatus>(["CONNECTING", "DISCONNECTED"]);

interface ReplyComposerProps {
  deviceId: string;
  deviceStatus: DeviceStatus;
  chatJid: string;
  onQueued: (reply: Reply) => void;
}

/** Writes to the conversation. Enter sends, Shift+Enter breaks the line. */
export function ReplyComposer({
  deviceId,
  deviceStatus,
  chatJid,
  onQueued,
}: ReplyComposerProps) {
  const { t } = useTranslation("conversations");
  const [text, setText] = useState("");
  const send = useSendMessage();
  const message = text.trim();
  const isConnected = deviceStatus === "CONNECTED";
  const isBlocked = !isConnected && !QUEUES.has(deviceStatus);
  // After an error the message may have been accepted anyway. Sending the same
  // text again keeps its key, so it never goes out twice.
  const lastTryRef = useRef<{ message: string; key: string } | null>(null);

  const handleSend = () => {
    if (!message || send.isPending || isBlocked) return;
    if (lastTryRef.current?.message !== message) {
      lastTryRef.current = { message, key: newIdempotencyKey() };
    }
    send.mutate(
      {
        deviceId,
        type: "chat",
        input: { chatJid, text: message },
        idempotencyKey: lastTryRef.current.key,
      },
      {
        onSuccess: ({ messageId, status }) => {
          lastTryRef.current = null;
          onQueued({
            messageId,
            status,
            text: message,
            sentAt: new Date().toISOString(),
          });
          // Keeps what was typed while this one was being accepted.
          setText((current) => (current.trim() === message ? "" : current));
        },
      },
    );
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
          loading={send.isPending}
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
