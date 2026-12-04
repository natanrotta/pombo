import { injectAll, injectable } from "tsyringe";
import {
  CHANNEL_CAPABILITIES,
  CHANNEL_MEDIA,
  type ChannelCapabilities,
  type ChannelSendType,
  type DeviceType,
  fileKindOfSend,
  type MediaKind,
  mediaKindOf,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import {
  type ChannelDeleteInput,
  type ChannelResendInput,
  type ChannelSendInput,
  type ChannelSendResult,
  type IChannel,
  mediaOf,
  type StartChatInput,
} from "@modules/conversations/domain/provider/channel.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const notSupported = (what: string, type: DeviceType): BadRequestError =>
  new BadRequestError(
    `A ${type} device cannot ${what}`,
    undefined,
    ErrorCodes.CHANNEL_NOT_SUPPORTED,
  );

/** A URL is checked by its channel when it is fetched; an upload, here. */
function assertFits(
  type: DeviceType,
  kind: MediaKind,
  upload: { mimeType: string; sizeBytes: number },
): void {
  const rule = CHANNEL_MEDIA[type][kind];
  if (!rule) throw notSupported(`send a ${kind} file`, type);
  if (!rule.mimeTypes.includes(upload.mimeType)) {
    throw new BadRequestError(
      `A ${type} device cannot send a ${upload.mimeType} as ${kind}`,
      undefined,
      ErrorCodes.FILE_INVALID_TYPE,
    );
  }
  if (upload.sizeBytes > rule.maxBytes) {
    throw new BadRequestError(
      `A ${type} device sends a ${kind} of up to ${rule.maxBytes} bytes`,
      undefined,
      ErrorCodes.MEDIA_TOO_LARGE,
    );
  }
}

/** The one place that picks a channel by the type of the device, and refuses
 *  what the channel cannot do before it is asked. */
@injectable()
export class ChannelRegistry {
  private readonly byType: ReadonlyMap<DeviceType, IChannel>;

  constructor(@injectAll(DI_TOKENS.Channel) channels: IChannel[]) {
    this.byType = new Map(channels.map((channel) => [channel.type, channel]));
  }

  capabilities(type: DeviceType): ChannelCapabilities {
    return CHANNEL_CAPABILITIES[type];
  }

  for(type: DeviceType): IChannel {
    const channel = this.byType.get(type);
    if (!channel) throw notSupported("be used here", type);
    return channel;
  }

  /** The types whose channel can fetch the photo of a chat. */
  withAvatars(): DeviceType[] {
    return [...this.byType.values()]
      .filter((channel) => channel.fetchAvatar !== undefined)
      .map((channel) => channel.type);
  }

  /** Sends through the device's channel, if it can send that. */
  send(type: DeviceType, input: ChannelSendInput): Promise<ChannelSendResult> {
    const kind: ChannelSendType = input.message.type;
    const capabilities = this.capabilities(type);
    if (!capabilities.send.includes(kind)) {
      return Promise.reject(notSupported(`send a ${kind}`, type));
    }
    if (input.replyToMessageId && !capabilities.quote) {
      return Promise.reject(notSupported("quote a message", type));
    }
    const { message } = input;
    const upload = mediaOf(message)?.upload;
    if (upload) {
      // A template's header is of the kind of its file.
      const fileKind =
        message.type === "template"
          ? mediaKindOf(upload.mimeType)
          : fileKindOfSend(message.type, type);
      try {
        if (!fileKind) {
          throw notSupported(`send a ${upload.mimeType} file`, type);
        }
        assertFits(type, fileKind, upload);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return this.for(type).send(input);
  }

  /** Sends a message that failed again, through the device's channel. */
  resend(
    type: DeviceType,
    input: ChannelResendInput,
  ): Promise<ChannelSendResult> {
    return this.for(type).resend(input);
  }

  /** Opens the chat of a number, where a number starts a conversation. */
  startChat(
    type: DeviceType,
    input: StartChatInput,
  ): Promise<{ chatId: string }> {
    const channel = this.byType.get(type);
    if (!channel?.startChat) {
      return Promise.reject(notSupported("start a chat by number", type));
    }
    return channel.startChat(input);
  }

  /** Takes one of our messages back for everybody, if the channel can. */
  deleteForEveryone(
    type: DeviceType,
    input: ChannelDeleteInput,
  ): Promise<ChannelSendResult> {
    const channel = this.byType.get(type);
    if (
      !this.capabilities(type).deleteForEveryone ||
      !channel?.deleteForEveryone
    ) {
      return Promise.reject(
        notSupported("delete a message for everyone", type),
      );
    }
    return channel.deleteForEveryone(input);
  }
}
