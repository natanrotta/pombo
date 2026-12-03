import { createContext } from "react";
import type { PreviewContent } from "@/modules/messaging";
import type {
  PendingSend,
  SendRequest,
} from "@/modules/conversations/presentation/utils/pendingSend";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** The chat a send goes to. */
export type SendChat = Pick<Chat, "id" | "deviceId">;

export interface ChatSendsContextValue {
  /** What was written in each chat and the chat does not have yet, by chat
   *  id, in the order it was written. A chat with none is not in it. */
  byChat: ReadonlyMap<string, readonly PendingSend[]>;
  send: (
    chat: SendChat,
    request: SendRequest,
    preview: PreviewContent,
    localSrc: string | null,
  ) => void;
  /** Tries a failed send again: the same key, unless the channel failed what
   *  the API took (then it goes as a new message, in the same row). */
  retry: (chat: SendChat, key: string) => void;
  discard: (chatId: string, key: string) => void;
  /** The channel did not deliver what the API took. */
  markFailed: (chatId: string, key: string) => void;
  /** The chat has these now: their rows live on as its messages. */
  settle: (chatId: string, keys: ReadonlySet<string>) => void;
}

export const ChatSendsContext = createContext<ChatSendsContextValue | null>(
  null,
);
