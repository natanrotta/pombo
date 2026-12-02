import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";
import type { ValidationSchema } from "@/shared/hooks/useFormState";
import type { RegisterInstagramDeviceInput } from "@/modules/devices/domain/entities/Device";
import {
  validateMetaId,
  validateName,
  validateToken,
} from "@/modules/devices/presentation/utils/officialDeviceForm";

export type InstagramDeviceForm = {
  [K in keyof RegisterInstagramDeviceInput]: string;
};

export const EMPTY_INSTAGRAM_FORM: InstagramDeviceForm = {
  name: "",
  instagramId: "",
  token: "",
};

export const instagramDeviceValidators: ValidationSchema<InstagramDeviceForm> =
  {
    name: validateName,
    instagramId: validateMetaId,
    token: validateToken,
  };

export const toRegisterInstagramInput = (
  form: InstagramDeviceForm,
): RegisterInstagramDeviceInput => ({
  name: form.name.trim(),
  instagramId: form.instagramId.trim(),
  token: form.token.trim(),
});

const FIELD_BY_CODE: Partial<Record<string, keyof InstagramDeviceForm>> = {
  [ErrorCodes.DEVICE_NAME_TAKEN]: "name",
  [ErrorCodes.INSTAGRAM_TOKEN_INVALID]: "token",
  [ErrorCodes.INSTAGRAM_ALREADY_REGISTERED]: "instagramId",
};

/** The field that an answer of the API is about. */
export const instagramFieldOfError = (
  error: unknown,
): keyof InstagramDeviceForm | undefined =>
  error instanceof AppError ? FIELD_BY_CODE[error.code] : undefined;

/** Nobody knows whether the account was registered. `INSTAGRAM_DISABLED` is
 *  the only failure that always comes before. */
export const isInstagramOutcomeUnknown = (error: unknown): boolean =>
  hadNoAnswer(error) &&
  !(error instanceof AppError && error.code === ErrorCodes.INSTAGRAM_DISABLED);
