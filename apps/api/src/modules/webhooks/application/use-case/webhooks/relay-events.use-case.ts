import { inject, injectable } from "tsyringe";
import type { DeviceStatus, DeviceWebhooks } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { Device } from "@modules/devices/domain/entity/device.entity";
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
  PendingStream,
} from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const MAX_STREAMS = 50;
const MAX_EVENTS = 100;
const PREVIEW_LENGTH = 160;

const HOOKS: Record<WebhookType, keyof DeviceWebhooks> = {
  "device.connected": "onConnect",
  "device.disconnected": "onDisconnect",
  "device.logged_out": "onDisconnect",
  "device.stopped": "onDisconnect",
  "device.alert": "onAlert",
  "message.received": "onReceive",
  "message.sent": "onSend",
  "message.status": "onMessageStatus",
  "chats.waiting": "onWaiting",
};

type Content = {
  [T in WebhookType]: { type: T; data: WebhookData[T] };
}[WebhookType];

/**
 * Turns new events of the log into webhook deliveries. The deliveries and the
 * position in the log are saved together, so a crash neither loses nor repeats
 * an event.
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
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(): Promise<void> {
    for (const stream of await this.deliveries.findPendingStreams(
      MAX_STREAMS,
    )) {
      try {
        await this.relay(stream);
      } catch (error) {
        // One broken stream must not stop the others.
        this.logger.error(
          {
            deviceId: stream.deviceId,
            message: error instanceof Error ? error.message : String(error),
          },
          "could not relay the events of a device",
        );
        // If this fails too, the database is down, and the log says so above.
        await this.deliveries
          .postponeStream(stream.deviceId)
          .catch(() => undefined);
      }
    }
  }

  private async relay({ deviceId, relayedSeq }: PendingStream): Promise<void> {
    const device = await this.devicesRepository.findByIdInternal(deviceId);
    if (!device) return; // deleted just now, and its stream with it

    const events = await this.events.listAfter(
      deviceId,
      relayedSeq,
      MAX_EVENTS,
    );
    const last = events.at(-1);
    // No events past the position: they were purged before being relayed. Jump
    // ahead, or this stream would stay pending forever.
    const toSeq = last?.seq ?? (await this.events.getRange(deviceId)).lastSeq;

    const created: NewDelivery[] = [];
    let cancelDisconnectsBefore: number | null = null;
    for (const event of events) {
      const content = await this.convert(device, event);
      if (!content) continue;
      if (content.type === "device.connected") {
        cancelDisconnectsBefore = event.seq;
      }
      const hook = HOOKS[content.type];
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
  }

  /** A drop usually lasts seconds. Waiting lets the reconnection cancel it. */
  private notBefore(type: WebhookType): Date {
    const wait =
      type === "device.disconnected" ? this.config.DISCONNECT_DEBOUNCE_MS : 0;
    return new Date(Date.now() + wait);
  }

  private async convert(
    device: Device,
    event: DeviceEvent,
  ): Promise<Content | null> {
    switch (event.type) {
      case "session.status":
        return sessionContent(event.payload);

      case "device.alert": {
        const { kind, reason = null, until = null } = event.payload;
        return { type: "device.alert", data: { kind, reason, until } };
      }

      case "chats.waiting":
        return { type: "chats.waiting", data: event.payload };

      case "message.status": {
        const { outboxId, status, reason = null } = event.payload;
        return {
          type: "message.status",
          data: { messageId: outboxId, status, reason },
        };
      }

      case "message.sent": {
        const { messageId, chatJid, messageType, origin, outboxId } =
          event.payload;
        const chat = await this.conversations.findChat(device.id, chatJid);
        return {
          type: "message.sent",
          data: {
            messageId: outboxId ?? null,
            storedMessageId: messageId,
            chatJid,
            phone: chat?.phone ?? null,
            messageType,
            origin,
          },
        };
      }

      case "message.received": {
        // Reading (and decrypting) a message nobody will receive is a waste.
        if (!device.webhooks.onReceive) return null;
        const { messageId, chatJid, messageType } = event.payload;
        const [chat, message] = await Promise.all([
          this.conversations.findChat(device.id, chatJid),
          this.conversations.findMessage(device.id, messageId),
        ]);
        const { senderName = null, content = null } = message?.toJSON() ?? {};
        return {
          type: "message.received",
          data: {
            messageId,
            chatJid,
            phone: chat?.phone ?? null,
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
