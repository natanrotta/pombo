import { useState } from "react";
import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/components/ui/Notice";
import { MessageInput } from "@/modules/conversations/presentation/components/MessageInput";
import type { DeviceStatus } from "@/modules/devices";

/** The connection comes back by itself or with one click, and the queue goes
 *  out then. In any other state the message would only expire. */
const QUEUES = new Set<DeviceStatus>(["CONNECTING", "DISCONNECTED"]);

interface ReplyComposerProps {
  deviceStatus: DeviceStatus;
  onSend: (text: string) => void;
}

/** Writes to an unofficial conversation. The field is free at once for the next
 *  message, as in WhatsApp. */
export function ReplyComposer({ deviceStatus, onSend }: ReplyComposerProps) {
  const { t } = useTranslation("conversations");
  const [text, setText] = useState("");
  const message = text.trim();
  const isConnected = deviceStatus === "CONNECTED";
  const isBlocked = !isConnected && !QUEUES.has(deviceStatus);

  const handleSend = () => {
    onSend(message);
    setText("");
  };

  return (
    <Stack gap={2} p={3} borderTopWidth="1px" borderColor="border.subtle">
      {!isConnected && (
        <Notice tone={isBlocked ? "warning" : "info"}>
          {t(isBlocked ? "reply.blocked" : "reply.queued")}
        </Notice>
      )}
      <MessageInput
        text={text}
        onChange={setText}
        onSend={handleSend}
        canSend={message !== "" && !isBlocked}
        maxLength={4096}
      />
    </Stack>
  );
}
