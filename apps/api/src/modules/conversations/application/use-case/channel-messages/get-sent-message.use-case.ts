import { inject, injectable } from "tsyringe";
import type { SentMessageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { channelDevice } from "./channel-device";

/** Where a send of a device is, whatever its channel. 202 never meant
 *  delivered: this is the real state. */
@injectable()
export class GetSentMessageUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(ChannelRegistry)
    private readonly channels: ChannelRegistry,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<SentMessageDTO> {
    const device = await channelDevice(this.devices, accountId, deviceId);
    return this.channels
      .for(device.type)
      .findSent(accountId, device.id, messageId);
  }
}
