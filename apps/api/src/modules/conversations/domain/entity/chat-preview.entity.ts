import type {
  ChatPreviewDTO,
  LastMessageDTO,
  StoredContent,
} from "@pingo/shared-types";
import type { Chat } from "./chat.entity";

export interface LastMessageProps extends Omit<LastMessageDTO, "sentAt"> {
  sentAt: Date;
}

/** Enough for one line of the list. */
const TEXT_LENGTH = 120;

/** The text is cut, and a contact card is only its name. */
function cut({ text, contact, ...content }: StoredContent): StoredContent {
  return {
    ...content,
    // By code point: cutting an emoji in half would produce invalid text.
    ...(text === undefined
      ? {}
      : { text: [...text].slice(0, TEXT_LENGTH).join("") }),
    ...(contact?.name === undefined ? {} : { contact: { name: contact.name } }),
  };
}

/** A conversation and its newest message, as the list shows them. */
export class ChatPreview {
  constructor(
    private readonly chat: Chat,
    private readonly lastMessage: LastMessageProps | null,
  ) {}

  public toJSON(): ChatPreviewDTO {
    const last = this.lastMessage;
    return {
      ...this.chat.toJSON(),
      deviceId: this.chat.deviceId,
      lastMessage: last && {
        ...last,
        content: last.content && cut(last.content),
        sentAt: last.sentAt.toISOString(),
      },
    };
  }
}
