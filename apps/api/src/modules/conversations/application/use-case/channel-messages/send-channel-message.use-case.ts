import { createHash } from "node:crypto";
import { inject, injectable } from "tsyringe";
import type { ApiTokenRecipientRule, MessageSource } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import {
  type ChatTarget,
  chatKeyOf,
} from "@modules/conversations/application/service/chat-target";
import { assertKnownRecipient } from "@modules/conversations/application/service/known-recipient";
import type {
  ChannelFileType,
  ChannelMediaSource,
  ChannelMessage,
  ChannelSendResult,
} from "@modules/conversations/domain/provider/channel.interface";
import { mediaOf } from "@modules/conversations/domain/provider/channel.interface";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import { mediaKey } from "@modules/conversations/domain/value-object/media-file";
import {
  isUploadId,
  isUploadUsable,
  uploadKey,
} from "@modules/conversations/domain/value-object/media-upload";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

const HOUR_SECONDS = 60 * 60;
/** What S3 signs at most. */
const MAX_LINK_SECONDS = 7 * 24 * HOUR_SECONDS;

/** A file as a request names it: a URL, or the id of an upload. */
export type RequestMedia = { url: string } | { id: string };

/** As `ChannelMessage`, but a file is a URL or the id of an upload. */
export type SendRequestMessage =
  | Extract<
      ChannelMessage,
      {
        type:
          | "text"
          | "reaction"
          | "location"
          | "contacts"
          | "buttons"
          | "list"
          | "cta_url"
          | "heart";
      }
    >
  | {
      type: ChannelFileType;
      media: RequestMedia;
      caption?: string | undefined;
      fileName?: string | undefined;
    }
  | {
      type: "template";
      templateId: string;
      variables: Record<string, string>;
      headerMedia?: RequestMedia | undefined;
    };

export interface SendChannelMessageInput {
  accountId: string;
  deviceId: string;
  to: ChatTarget;
  message: SendRequestMessage;
  replyToMessageId?: string | undefined;
  lastMessageId?: string | undefined;
  idempotencyKey: string;
  source: MessageSource;
  allowedRecipients: string[];
  /** `known`: only to a chat of the device where the person already wrote (a
   *  token's rule). The dashboard sends to `anyone`. */
  recipientRule: ApiTokenRecipientRule;
  allowMediaUrls: boolean;
  /** Who sent it from the dashboard; the API and the MCP have none. */
  userId?: string | undefined;
}

/**
 * Sends from any device of the account, through its channel: the one send of
 * the API and the MCP. It finds the device, names the chat as its channel does,
 * gives the message its own copy of an upload, with a link the channel can
 * fetch, and lets the registry refuse what the channel cannot do.
 *
 * A token whose rule is `known` sends only where the person already wrote
 * (`Chat.hasWritten`): anyone else is refused before anything is queued.
 */
@injectable()
export class SendChannelMessageUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.MessageMediaRepository)
    private readonly media: IMessageMediaRepository,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    input: SendChannelMessageInput,
    now = new Date(),
  ): Promise<ChannelSendResult> {
    const device = await this.devices.findAny(input.accountId, input.deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const to = await chatKeyOf(
      this.channels,
      this.conversations,
      { accountId: input.accountId, id: device.id, type: device.type },
      input.to,
    );
    await assertKnownRecipient(
      this.conversations,
      this.channels,
      input.recipientRule,
      { accountId: input.accountId, device, key: to },
    );
    const message = await this.message(input, now);
    try {
      return await this.channels.send(device.type, {
        accountId: input.accountId,
        deviceId: device.id,
        to,
        message,
        ...(input.replyToMessageId && {
          replyToMessageId: input.replyToMessageId,
        }),
        idempotencyKey: input.idempotencyKey,
        source: input.source,
        allowedRecipients: input.allowedRecipients,
        allowMediaUrls: input.allowMediaUrls,
        lastMessageId: input.lastMessageId,
        ...(input.userId && { userId: input.userId }),
      });
    } catch (error) {
      await this.dropUnusedCopy(input.accountId, message);
      throw error;
    }
  }

  /** A send that was refused before it had a message leaves the copy of its
   *  upload with nobody: it goes. One that failed later keeps it, for its
   *  message. Never in the way of the error. */
  private async dropUnusedCopy(
    accountId: string,
    message: ChannelMessage,
  ): Promise<void> {
    const key = mediaOf(message)?.upload?.key;
    if (key === undefined) return;
    try {
      if (!(await this.media.isKeyUsed(accountId, key))) {
        await this.storage.delete(key);
      }
    } catch (error) {
      this.logger.warn(
        {
          accountId,
          error: error instanceof Error ? error.message : String(error),
        },
        "send: could not delete the unused copy of an upload",
      );
    }
  }

  private async message(
    input: SendChannelMessageInput,
    now: Date,
  ): Promise<ChannelMessage> {
    const { message } = input;
    switch (message.type) {
      case "text":
      case "reaction":
      case "location":
      case "contacts":
      case "buttons":
      case "list":
      case "cta_url":
      case "heart":
        return message;
      case "template": {
        const { headerMedia, ...template } = message;
        return headerMedia
          ? {
              ...template,
              headerMedia: await this.source(input, headerMedia, now),
            }
          : template;
      }
      default:
        return {
          ...message,
          media: await this.source(input, message.media, now),
        };
    }
  }

  /**
   * A URL as it came. An upload becomes the file of the message: its own
   * copy, under the device, with a link the channel can fetch. The upload is
   * looked for only under the folder of the account that asks, and the copy
   * is named after the send, so the same request again writes the same file.
   */
  private async source(
    { accountId, deviceId, idempotencyKey }: SendChannelMessageInput,
    media: RequestMedia,
    now: Date,
  ): Promise<ChannelMediaSource> {
    if ("url" in media) return { url: media.url };
    const from = isUploadId(media.id) ? uploadKey(accountId, media.id) : null;
    const upload = from === null ? null : await this.storage.stat(from);
    if (from === null || !upload || !isUploadUsable(upload.modifiedAt, now)) {
      throw new NotFoundError(
        "Upload not found, or too old to send: upload the file again",
        undefined,
        ErrorCodes.MEDIA_NOT_FOUND,
      );
    }
    const copy = createHash("sha256")
      .update(`${idempotencyKey}\n${media.id}`)
      .digest("hex")
      .slice(0, 32);
    const key = mediaKey(accountId, deviceId, copy);
    await this.storage.copy(from, key);
    // It must last as long as the send may wait in its queue.
    const seconds = Math.min(
      (this.config.OUTBOX_TTL_HOURS + 1) * HOUR_SECONDS,
      MAX_LINK_SECONDS,
    );
    const link = await this.storage.getSignedUrl(key, seconds, {
      contentType: upload.mimeType,
    });
    return {
      upload: {
        id: media.id,
        key,
        link,
        mimeType: upload.mimeType,
        sizeBytes: upload.sizeBytes,
        // The name a client gave the file comes in the send, not here.
        fileName: null,
      },
    };
  }
}
