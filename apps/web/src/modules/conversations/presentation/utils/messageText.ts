import type { DeviceType } from "@pingo/shared-types";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

type Translate = (key: string, options?: Record<string, string>) => string;

/** What a message says. `null` for a file with no caption. */
export function messageText(
  { content, type }: Pick<ChatMessage, "content" | "type">,
  t: Translate,
  deviceType: DeviceType,
): string | null {
  if (content === null) return t("unreadable");
  if (content.text !== undefined) return content.text;
  if (content.reaction) {
    return content.reaction.emoji
      ? t("reaction.added", { emoji: content.reaction.emoji })
      : t("reaction.removed");
  }
  if (content.location) {
    const { name, latitude, longitude } = content.location;
    return [name, `${latitude}, ${longitude}`].filter(Boolean).join(" · ");
  }
  if (content.contact?.name) return content.contact.name;
  if (content.media) return null;
  // Only an unofficial number is also open on a phone.
  return type === "unsupported" && deviceType === "WHATSAPP_OFFICIAL"
    ? t("unsupportedOfficial")
    : t(`type.${type}`);
}
