import type { Device } from "@/modules/devices";
import { InstagramChatThread } from "@/modules/conversations/presentation/components/InstagramChatThread";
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
  switch (device.type) {
    case "WHATSAPP_OFFICIAL":
      return (
        <OfficialChatThread
          device={device}
          chat={chat}
          chatUpdatedAt={chatUpdatedAt}
          onBack={onBack}
        />
      );
    case "INSTAGRAM":
      return (
        <InstagramChatThread
          device={device}
          chat={chat}
          chatUpdatedAt={chatUpdatedAt}
          onBack={onBack}
        />
      );
    case "WHATSAPP":
      return <WhatsAppChatThread device={device} chat={chat} onBack={onBack} />;
  }
}
