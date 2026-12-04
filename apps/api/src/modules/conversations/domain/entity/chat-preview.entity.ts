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

/** The text is cut, a contact card is only its name, and buttons or a list
 *  only say what they are. */
function cut({
  text,
  contact,
  contacts,
  interactive,
  ...content
}: StoredContent): StoredContent {
  return {
    ...content,
    // By code point: cutting an emoji in half would produce invalid text.
    ...(text === undefined
      ? {}
      : { text: [...text].slice(0, TEXT_LENGTH).join("") }),
    ...(contact?.name === undefined ? {} : { contact: { name: contact.name } }),
    ...(contacts && {
      contacts: contacts.map(({ name }) =>
        name === undefined ? {} : { name },
      ),
    }),
    ...(interactive && { interactive: { kind: interactive.kind } }),
  };
}

/** What the tabs of the inbox read, kept by whoever stores a message
 *  (`core/database/chat-activity.ts`, and the connector). */
export interface InboxState {
  waitingSince: Date | null;
  hasPostMessages: boolean;
}

const NO_STATE: InboxState = { waitingSince: null, hasPostMessages: false };

/** A conversation and its newest message, as the list shows them. */
export class ChatPreview {
  constructor(
    private readonly chat: Chat,
    private readonly lastMessage: LastMessageProps | null,
    /** Of the person, or of the group; null without a photo. */
    private readonly avatarKey: string | null = null,
    private readonly inbox: InboxState = NO_STATE,
  ) {}

  get id(): string {
    return this.chat.id;
  }

  /** Where the list goes on from: the time it is ordered by, and its id. */
  get lastMessageAt(): Date | null {
    return this.chat.lastMessageAt;
  }

  /** The path of the photo. It changes with the photo, whose key ends in a
   *  new id, so a browser never shows an old one from its cache. */
  private get avatarUrl(): string | null {
    if (!this.avatarKey) return null;
    const version = this.avatarKey.split("/").at(-1) ?? "";
    return `/media/avatars/${this.chat.id}?v=${encodeURIComponent(version)}`;
  }

  public toJSON(): ChatPreviewDTO {
    const last = this.lastMessage;
    return {
      ...this.chat.toJSON(),
      deviceId: this.chat.deviceId,
      avatarUrl: this.avatarUrl,
      waitingSince: this.inbox.waitingSince?.toISOString() ?? null,
      hasPostMessages: this.inbox.hasPostMessages,
      lastMessage: last && {
        ...last,
        content: last.content && cut(last.content),
        sentAt: last.sentAt.toISOString(),
      },
    };
  }
}
