import { inject, injectable } from "tsyringe";
import type { ChatPreviewDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ListChatPreviewsDTO } from "@modules/conversations/application/dto/conversation.dto";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** The conversations of every device of the account, or of one, each with its
 *  newest message. Only for the dashboard: an agent asks for the messages of
 *  the chat it needs. */
@injectable()
export class ListChatPreviewsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  async execute(
    accountId: string,
    { deviceId, ...filter }: ListChatPreviewsDTO,
  ): Promise<ChatPreviewDTO[]> {
    const previews = await this.conversations.listChatPreviews(
      await this.resolveDevices(accountId, deviceId),
      filter,
    );
    return previews.map((preview) => preview.toJSON());
  }

  /** Only ids that this account owns ever reach the conversations. */
  private async resolveDevices(
    accountId: string,
    deviceId: string | undefined,
  ): Promise<string[]> {
    if (deviceId === undefined) {
      const devices = await this.devicesRepository.list(accountId);
      return devices.map(({ id }) => id);
    }
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    return [device.id];
  }
}
