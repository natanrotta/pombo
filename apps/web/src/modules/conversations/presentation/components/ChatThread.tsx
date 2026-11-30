import type { Device } from "@/modules/devices";
import { OfficialChatThread } from "@/modules/conversations/presentation/components/OfficialChatThread";
import { WhatsAppChatThread } from "@/modules/conversations/presentation/components/WhatsAppChatThread";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface ChatThreadProps {
  /** The device of the chat. */
  device: Device;
  chat: Chat;
  /** When `chat` was loaded; 0 when it is not in the list any more. */
  chatUpdatedAt: number;
  /** Phones show one panel at a time. */
  onBack: () => void;
}

/** One open conversation. Mount it with the chat as `key`: its pending replies
 *  and its draft belong to that chat only. */
export function ChatThread({
  device,
  chat,
  chatUpdatedAt,
  onBack,
}: ChatThreadProps) {
  return device.type === "WHATSAPP_OFFICIAL" ? (
    <OfficialChatThread
      device={device}
      chat={chat}
      chatUpdatedAt={chatUpdatedAt}
      onBack={onBack}
    />
  ) : (
    <WhatsAppChatThread device={device} chat={chat} onBack={onBack} />
  );
}
