import { formatFullPhone } from "@/shared/utils/phone";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** The best name there is: the contact's, the `@username` of Instagram, the
 *  number, or WhatsApp's id. An official chat may have none of them. */
export function chatTitle(chat: Chat, t: (key: string) => string): string {
  if (chat.name) return chat.name;
  if (chat.username) return `@${chat.username}`;
  return chat.phone
    ? formatFullPhone(chat.phone)
    : (chat.jid ?? t("unknownContact"));
}
