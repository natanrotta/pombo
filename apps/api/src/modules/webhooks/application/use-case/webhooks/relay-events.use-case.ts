import { inject, injectable } from "tsyringe";
import type { DeviceStatus, DeviceWebhooks } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { ChatMessage } from "@modules/conversations/domain/entity/chat-message.entity";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type {
  DeviceEvent,
  IDeviceEventsRepository,
} from "@modules/events/domain/repository/device-events-repository.interface";
import type {
  WebhookData,
  WebhookEvent,
  WebhookType,
} from "@modules/webhooks/domain/entity/webhook-event";
import type {
  IWebhookDeliveriesRepository,
  NewDelivery,
} from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import {
  type DeliveryWork,
  WEBHOOK_DELIVERY_QUEUE,
} from "@modules/webhooks/domain/value-object/webhook-queues";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

const MAX_EVENTS = 100;
/** Then the device goes to the end of the line. */
const MAX_BATCHES = 10;
const PREVIEW_LENGTH = 160;

const HOOKS: Record<WebhookType, keyof DeviceWebhooks> = {
  "device.connected": "onConnect",
  "device.disconnected": "onDisconnect",
  "device.logged_out": "onDisconnect",
  "device.stopped": "onDisconnect",
  "device.alert": "onAlert",
  "message.received": "onReceive",
  "message.sent": "onSend",
  "message.reaction": "onReceive",
  "message.status": "onMessageStatus",
  "chats.waiting": "onWaiting",
  "device.official_status": "onAlert",
  "message.updated": "onReceive",
  "comment.received": "onComment",
  "mention.received": "onMention",
};

type Content = {
  [T in WebhookType]: { type: T; data: WebhookData[T] };
}[WebhookType];

/** What the events of a batch point to, read all at once. */
interface Context {
  chats: Map<string, Chat>;
  messages: Map<string, ChatMessage>;
}

/**
 * Turns new events of a device into webhook deliveries, whatever its type. The
 * deliveries and the position in the log are saved together, so a crash neither
 * loses nor repeats an event, and two jobs of one device cannot both win.
 */
@injectable()
export class RelayEventsUseCase {
  constructor(
    @inject(DI_TOKENS.WebhookDeliveriesRepository)
    private readonly deliveries: IWebhookDeliveriesRepository,
    @inject(DI_TOKENS.DeviceEventsRepository)
    private readonly events: IDeviceEventsRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  /** Whether there may be more. */
  async execute(deviceId: string): Promise<boolean> {
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      if (!(await this.relay(deviceId))) return false;
    }
    return true;
  }

  private async relay(deviceId: string): Promise<boolean> {
    const stream = await this.deliveries.findStream(deviceId);
    if (!stream || stream.relayedSeq >= stream.lastSeq) return false;
    const device = await this.devicesRepository.findByIdInternal(deviceId);
    if (!device) return false; // deleted just now, and its stream with it

    const { relayedSeq } = stream;
    const events = await this.events.listAfter(
      deviceId,
      relayedSeq,
      MAX_EVENTS,
    );
    const last = events.at(-1);
    // No events past the position: they were purged before being relayed. Jump
    // ahead, or this stream would stay pending forever.
    const toSeq = last?.seq ?? stream.lastSeq;

    const context = await this.readContext(device, events);
    const created: NewDelivery[] = [];
    let cancelDisconnectsBefore: number | null = null;
    for (const event of events) {
      const content = this.convert(device, event, context);
      if (!content) continue;
      if (content.type === "device.connected") {
        cancelDisconnectsBefore = event.seq;
      }
      const hook = hookOf(content);
      // No URL: webhooks are optional.
      if (!device.webhooks[hook] || !device.webhookSecret) continue;
      created.push({
        hook,
        event: {
          eventId: `evt_${deviceId}_${event.seq}`,
          deviceId,
          seq: event.seq,
          timestamp: event.createdAt.toISOString(),
          ...content,
        } as WebhookEvent,
        notBefore: this.notBefore(content.type),
      });
    }
    await this.deliveries.fanOut({
      deviceId,
      fromSeq: relayedSeq,
      toSeq,
      deliveries: created,
      cancelDisconnectsBefore,
    });
    await this.announce(deviceId, created);
    return toSeq < stream.lastSeq || events.length === MAX_EVENTS;
  }

  /** Once per URL, when its first delivery can leave. */
  private async announce(
    deviceId: string,
    created: NewDelivery[],
  ): Promise<void> {
    const first = new Map<DeliveryWork["hook"], Date>();
    for (const { hook, notBefore } of created) {
      if (!first.has(hook)) first.set(hook, notBefore);
    }
    for (const [hook, notBefore] of first) {
      await this.queues.announce(
        WEBHOOK_DELIVERY_QUEUE,
        { deviceId, hook },
        Math.max(notBefore.getTime() - Date.now(), 0),
      );
    }
  }

  private async readContext(
    device: AnyDevice,
    events: DeviceEvent[],
  ): Promise<Context> {
    const chatIds = new Set<string>();
    const messageIds = new Set<string>();
    for (const event of events) {
      if (event.type === "message.received") {
        // Reading a message nobody will receive is a waste.
        if (!device.webhooks.onReceive) continue;
        messageIds.add(event.payload.messageId);
        chatIds.add(event.payload.chatId);
      } else if (event.type === "message.sent" && device.webhooks.onSend) {
        chatIds.add(event.payload.chatId);
      } else if (event.type === "message.reaction") {
        const hook = event.payload.fromMe ? "onSend" : "onReceive";
        if (device.webhooks[hook]) chatIds.add(event.payload.chatId);
      }
    }
    const [chats, messages] = await Promise.all([
      this.conversations.findChatsById(device.accountId, device.id, [
        ...chatIds,
      ]),
      this.conversations.findMessages(device.accountId, device.id, [
        ...messageIds,
      ]),
    ]);
    return {
      chats: new Map(chats.map((chat) => [chat.id, chat])),
      messages: new Map(messages.map((message) => [message.id, message])),
    };
  }

  /** A drop usually lasts seconds. Waiting lets the reconnection cancel it. */
  private notBefore(type: WebhookType): Date {
    const wait =
      type === "device.disconnected" ? this.config.DISCONNECT_DEBOUNCE_MS : 0;
    return new Date(Date.now() + wait);
  }

  private convert(
    device: AnyDevice,
    event: DeviceEvent,
    { chats, messages }: Context,
  ): Content | null {
    switch (event.type) {
      case "session.status":
        return sessionContent(event.payload);

      case "device.alert": {
        const { kind, reason = null, until = null } = event.payload;
        return { type: "device.alert", data: { kind, reason, until } };
      }

      case "chats.waiting":
        return { type: "chats.waiting", data: event.payload };

      case "message.updated": {
        const { messageId, chatId, change } = event.payload;
        return { type: "message.updated", data: { messageId, chatId, change } };
      }

      case "interaction.received": {
        const { interactionId, kind, mediaId } = event.payload;
        // Events saved before the comments entered the chats have no chat.
        const chatId = event.payload.chatId ?? null;
        const messageId = event.payload.messageId ?? null;
        return kind === "MENTION"
          ? {
              type: "mention.received",
              data: { interactionId, mediaId, chatId, messageId },
            }
          : {
              type: "comment.received",
              data: { interactionId, kind, mediaId, chatId, messageId },
            };
      }

      case "official.status": {
        const { status, reason = null } = event.payload;
        return { type: "device.official_status", data: { status, reason } };
      }

      case "message.status": {
        const { outboxId, status, reason = null, error } = event.payload;
        return {
          type: "message.status",
          data: {
            messageId: outboxId,
            status,
            reason,
            ...(error && { error }),
          },
        };
      }

      case "message.sent": {
        const { messageId, chatId, chatJid, messageType, origin, outboxId } =
          event.payload;
        return {
          type: "message.sent",
          data: {
            messageId: outboxId ?? null,
            storedMessageId: messageId,
            chatId,
            chatJid,
            phone: chats.get(chatId)?.phone ?? null,
            messageType,
            origin,
          },
        };
      }

      case "message.reaction": {
        const { outboxId = null, ...reaction } = event.payload;
        return {
          type: "message.reaction",
          data: {
            ...reaction,
            phone: chats.get(reaction.chatId)?.phone ?? null,
            outboxId,
          },
        };
      }

      case "message.received": {
        if (!device.webhooks.onReceive) return null;
        const { messageId, chatId, chatJid, messageType } = event.payload;
        const { senderName = null, content = null } =
          messages.get(messageId)?.toJSON() ?? {};
        return {
          type: "message.received",
          data: {
            messageId,
            chatId,
            chatJid,
            phone: chats.get(chatId)?.phone ?? null,
            senderName,
            messageType,
            preview: preview(content?.text),
          },
        };
      }
    }
    // A type written by a newer connector: skip it, so it does not block the
    // events behind it.
    return null;
  }
}

/** A reaction goes where the messages of its side go. */
const hookOf = (content: Content): keyof DeviceWebhooks =>
  content.type === "message.reaction" && content.data.fromMe
    ? "onSend"
    : HOOKS[content.type];

const sessionContent = (payload: {
  status: DeviceStatus;
  reason?: string;
  identifier?: string;
}): Content | null => {
  const { status, identifier = null } = payload;
  const reason = payload.reason ?? null;
  switch (status) {
    case "CONNECTED":
      return { type: "device.connected", data: { identifier } };
    case "LOGGED_OUT":
      return { type: "device.logged_out", data: { reason } };
    case "QR_PENDING":
      return null;
    case "DISCONNECTED":
      return { type: "device.disconnected", data: { reason } };
    case "CONNECTING":
      // Opening a session is not news; losing one is.
      return reason === "connecting" ||
        reason === "pairing" ||
        reason === "paired"
        ? null
        : { type: "device.disconnected", data: { reason } };
    default:
      return { type: "device.stopped", data: { status, reason } };
  }
};

const preview = (text: string | undefined): string | null => {
  if (!text) return null;
  // By code point: cutting an emoji in half would produce invalid text.
  const characters = [...text];
  return characters.length <= PREVIEW_LENGTH
    ? text
    : `${characters.slice(0, PREVIEW_LENGTH).join("")}…`;
};
