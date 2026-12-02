import { inject, injectable } from "tsyringe";
import type { InstagramInteractionsPageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { ListInstagramInteractionsDTO } from "@modules/instagram/application/dto/instagram.dto";
import type { InteractionPosition } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const encode = ({ occurredAt, id }: InteractionPosition): string =>
  `${occurredAt.getTime()}_${id}`;

const decode = (value: string): InteractionPosition => {
  const [time, id] = value.split("_");
  const occurredAt = new Date(Number(time));
  if (!time || !id || Number.isNaN(occurredAt.getTime())) {
    throw new BadRequestError(
      "Invalid position",
      undefined,
      ErrorCodes.BAD_REQUEST,
    );
  }
  return { occurredAt, id };
};

/** The comments and mentions of one device, or of every Instagram device of the
 *  account, newest first. */
@injectable()
export class ListInstagramInteractionsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
  ) {}

  async execute(
    accountId: string,
    { deviceId, kind, before, limit }: ListInstagramInteractionsDTO,
    /** Hides the devices that a token does not reach. */
    canUse: (deviceId: string) => boolean = () => true,
  ): Promise<InstagramInteractionsPageDTO> {
    const deviceIds = await this.resolveDevices(accountId, deviceId, canUse);
    // One extra row tells whether there is another page.
    const found =
      deviceIds.length === 0
        ? []
        : await this.interactions.list(deviceIds, {
            kind,
            before: before === undefined ? undefined : decode(before),
            limit: limit + 1,
          });
    const page = found.slice(0, limit);
    const last = page.at(-1);
    const now = new Date();
    return {
      interactions: page.map((interaction) => interaction.toJSON(now)),
      nextBefore: found.length > limit && last ? encode(last) : null,
    };
  }

  /** Only ids that this account owns ever reach the interactions. */
  private async resolveDevices(
    accountId: string,
    deviceId: string | undefined,
    canUse: (deviceId: string) => boolean,
  ): Promise<string[]> {
    if (deviceId === undefined) {
      const devices = await this.devicesRepository.list(accountId);
      return devices
        .filter((device) => device.type === "INSTAGRAM" && canUse(device.id))
        .map(({ id }) => id);
    }
    const device = await this.devicesRepository.findInstagram(
      accountId,
      deviceId,
    );
    if (!device || !canUse(device.id)) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    return [device.id];
  }
}
