import { useContext } from "react";
import {
  ChatSendsContext,
  type ChatSendsContextValue,
} from "@/modules/conversations/presentation/context/chatSendsContextValue";

/** The sends of the inbox (`ChatSendsProvider`). */
export function useChatSendsStore(): ChatSendsContextValue {
  const value = useContext(ChatSendsContext);
  if (!value) {
    throw new Error("useChatSendsStore must be used inside ChatSendsProvider");
  }
  return value;
}
