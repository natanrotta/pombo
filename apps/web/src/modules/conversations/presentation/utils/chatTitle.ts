import { formatPhoneDisplay } from "@/shared/utils/phone";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** The best name there is: the contact's, the number, or WhatsApp's id. */
export function chatTitle(chat: Chat): string {
  if (chat.name) return chat.name;
  return chat.phone ? formatPhoneDisplay(chat.phone) : chat.jid;
}
