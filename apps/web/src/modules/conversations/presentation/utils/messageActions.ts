import type { DeviceType, MessageReactionDTO } from "@pingo/shared-types";
import { canSendNow, type Device } from "@/modules/devices";
import type {
  ChatMessage,
  DeleteScope,
} from "@/modules/conversations/domain/entities/Conversation";

/** The reactions offered on WhatsApp, in the prototype's order. */
export const WHATSAPP_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;
/** Instagram reacts only with a heart. */
export const INSTAGRAM_REACTIONS = ["❤️"] as const;

const HOUR_MS = 60 * 60 * 1000;
/** WhatsApp takes one of our messages back for everyone this long after it
 *  was sent (the API's `DELETE_FOR_EVERYONE_WINDOW_MS`). */
const DELETE_FOR_EVERYONE_MS = 60 * HOUR_MS;
/** Meta takes a reaction of an official number only to a message the person
 *  sent in the last 30 days. */
const OFFICIAL_REACTION_MS = 30 * 24 * HOUR_MS;

/** A QR code number comes back by itself or with one click, and its queue
 *  goes out then. In any other state what is sent would only expire. */
const QUEUES = new Set<string>(["CONNECTING", "DISCONNECTED"]);

/** Whether the device sends now, keeps what is sent in its queue, or can
 *  send nothing. */
export function writeStateOf(
  device: Pick<Device, "type" | "status">,
): "now" | "queued" | "blocked" {
  if (canSendNow(device)) return "now";
  return device.type === "WHATSAPP" && QUEUES.has(device.status)
    ? "queued"
    : "blocked";
}

/** What the conversation allows now, the same for each of its messages. */
export interface ActionContext {
  channel: DeviceType;
  /** The device sends, or queues what is sent. */
  canWrite: boolean;
  /** The 24 h window of an official number or of the Direct. */
  isWindowOpen: boolean;
  /** How much the server's clock is ahead of the browser's. */
  clockOffset: number;
}

/** What may be done with one message. */
export interface MessageActionSet {
  /** The reactions offered; empty when it takes none. */
  reactions: readonly string[];
  canReply: boolean;
  /** Its text or caption; `null` when it has none. */
  copyText: string | null;
  /** Who it can be deleted for, in the menu's order; empty: never. */
  deleteScopes: readonly DeleteScope[];
}

/** Meta's id of a direct message: a comment, a mention or a tap on a button
 *  carries Pingo's own (`comment:…`), which nothing quotes or reacts to. */
const hasChannelId = ({ waMessageId }: Pick<ChatMessage, "waMessageId">) =>
  waMessageId !== null && !waMessageId.includes(":");

/**
 * Only what the API takes for this message (`CHANNEL_CAPABILITIES` and each
 * channel's own rules), so nothing offered is refused:
 * - WhatsApp (QR code): the six reactions and a quote, on any message; ours
 *   is also deleted for everyone within 60 h (D4).
 * - Official: reactions only to theirs of the last 30 days, and quotes, both
 *   inside the 24 h window.
 * - Instagram: a heart only to theirs, and quotes, inside the window, never
 *   to a comment, a mention or a postback.
 * Any message is deleted for me, only in Pingo, with its file (D9). A deleted
 * message offers nothing; a text or a caption can be copied.
 */
export function messageActionsOf(
  message: ChatMessage,
  { channel, canWrite, isWindowOpen, clockOffset }: ActionContext,
  now = Date.now() + clockOffset,
): MessageActionSet | null {
  if (message.deletedAt !== null || message.type === "system") return null;
  const text = message.content?.text?.trim();
  const copyText = text ? (message.content?.text ?? null) : null;
  const age = now - Date.parse(message.sentAt);
  const isOurs = message.fromMe;
  const isQr = channel === "WHATSAPP";
  const opens = canWrite && (isQr || isWindowOpen) && hasChannelId(message);

  let reactions: readonly string[] = [];
  if (opens) {
    if (isQr) reactions = WHATSAPP_REACTIONS;
    else if (channel === "WHATSAPP_OFFICIAL") {
      reactions =
        !isOurs && age <= OFFICIAL_REACTION_MS ? WHATSAPP_REACTIONS : [];
    } else if (!isOurs) reactions = INSTAGRAM_REACTIONS;
  }

  // For me on any message of any channel (D9); for everyone only ours on a
  // QR code number, while WhatsApp still takes it back (D4).
  const forEveryone =
    isOurs &&
    isQr &&
    canWrite &&
    message.waMessageId !== null &&
    age <= DELETE_FOR_EVERYONE_MS;
  const deleteScopes: readonly DeleteScope[] = forEveryone
    ? ["everyone", "me"]
    : ["me"];

  return { reactions, canReply: opens, copyText, deleteScopes };
}

/** Our reaction to a message, as the API has it. */
export const ourReaction = (message: Pick<ChatMessage, "reactions">) =>
  message.reactions.find(({ fromMe }) => fromMe)?.emoji ?? null;

/**
 * The reactions of a message with ours as just chosen (`""`: taken back), in
 * place of the one the API has: ours is counted once, whatever the API says
 * meanwhile. `undefined`: nothing chosen here.
 */
export function withOurReaction(
  reactions: readonly MessageReactionDTO[],
  chosen: string | undefined,
  at: string,
): MessageReactionDTO[] {
  if (chosen === undefined) return [...reactions];
  const theirs = reactions.filter(({ fromMe }) => !fromMe);
  return chosen === ""
    ? theirs
    : [
        ...theirs,
        { emoji: chosen, fromMe: true, senderName: null, reactedAt: at },
      ];
}
