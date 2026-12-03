import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";

/** The API's limit for a device's name, after trimming. */
export const DEVICE_NAME_MAX = 100;

/** The name can be saved: it changed, it is not empty and it fits. */
export function canSaveDeviceName(draft: string, saved: string): boolean {
  const name = draft.trim();
  return name !== "" && name !== saved && name.length <= DEVICE_NAME_MAX;
}

/** The API refused the name: another device of the account has it. */
export const isDeviceNameTaken = (error: unknown): boolean =>
  error instanceof AppError && error.code === ErrorCodes.DEVICE_NAME_TAKEN;
