import { injectAll, injectable } from "tsyringe";
import {
  CHANNEL_CAPABILITIES,
  type ChannelCapabilities,
  type ChannelSendType,
  type DeviceType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  ChannelSendInput,
  ChannelSendResult,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const notSupported = (what: string, type: DeviceType): BadRequestError =>
  new BadRequestError(
    `A ${type} device cannot ${what}`,
    undefined,
    ErrorCodes.CHANNEL_NOT_SUPPORTED,
  );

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
    return this.for(type).send(input);
  }
}
