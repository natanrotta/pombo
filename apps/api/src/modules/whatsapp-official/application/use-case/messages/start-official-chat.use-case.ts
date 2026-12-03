import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface StartOfficialChatInput {
  accountId: string;
  deviceId: string;
  /** E.164 digits. */
  phone: string;
}

/**
 * "Nova conversa" on an official number: the chat of the phone, the one a send
 * to it would use. Meta is not asked: nothing is sent. A chat whose 24 h window
 * is closed (or never opened) takes only a template first, as any send to it
 * (`WINDOW_CLOSED`), so the dashboard offers the templates.
 */
@injectable()
export class StartOfficialChatUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devices: IDevicesRepository,
    @inject(DI_TOKENS.OfficialOutboxRepository)
    private readonly outbox: IOfficialOutboxRepository,
  ) {}

  async execute({
    accountId,
    deviceId,
    phone,
  }: StartOfficialChatInput): Promise<{ chatId: string }> {
    const device = await this.devices.findOfficial(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const chatId = await this.outbox.openChat({
      accountId,
      deviceId: device.id,
      phone,
    });
    return { chatId };
  }
}
