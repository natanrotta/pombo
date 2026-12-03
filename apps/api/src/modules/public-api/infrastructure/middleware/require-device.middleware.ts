import type { NextFunction, Request, Response } from "express";
import { container } from "tsyringe";
import {
  CHANNEL_CAPABILITIES,
  type ChannelCapabilities,
  type DeviceType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { requireAccess } from "./api-token-auth.middleware";

/** A yes-or-no capability of a channel (`templates`, `comments`…). */
export type ChannelFeature = {
  [K in keyof ChannelCapabilities]: ChannelCapabilities[K] extends boolean
    ? K
    : never;
}[keyof ChannelCapabilities];

export interface PublicDevice {
  id: string;
  type: DeviceType;
}

/**
 * Loads the device of the path, of the token's account, of any type
 * (`DEVICE_NOT_FOUND` otherwise). With a feature, a channel without it is
 * refused (`CHANNEL_NOT_SUPPORTED`) before any use case runs. Runs after
 * `requireApiScope`, which already refused a device the token cannot use.
 */
export function requireDevice(feature?: ChannelFeature) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { accountId } = requireAccess(req);
      const { deviceId } = req.params as { deviceId: string };
      const device = await container
        .resolve<IDevicesRepository>(DI_TOKENS.DevicesRepository)
        .findRef(accountId, deviceId);
      if (!device) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
      if (feature && !CHANNEL_CAPABILITIES[device.type][feature]) {
        throw new BadRequestError(
          `A ${device.type} device has no ${feature}`,
          undefined,
          ErrorCodes.CHANNEL_NOT_SUPPORTED,
        );
      }
      res.locals["device"] = { id: device.id, type: device.type };
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** The device `requireDevice` loaded. */
export function deviceOf(res: Response): PublicDevice {
  const device = res.locals["device"] as PublicDevice | undefined;
  if (!device) throw new Error("requireDevice did not run on this route");
  return device;
}
