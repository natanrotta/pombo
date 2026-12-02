import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";
import type { ValidationSchema } from "@/shared/hooks/useFormState";
import type { RegisterOfficialDeviceInput } from "@/modules/devices/domain/entities/Device";

export type OfficialDeviceForm = {
  [K in keyof RegisterOfficialDeviceInput]: string;
};

export const EMPTY_OFFICIAL_FORM: OfficialDeviceForm = {
  name: "",
  token: "",
  businessId: "",
  phoneId: "",
};

// The limits of the API, which also ignores the spaces around.
const required = (value: string) => (value.trim() ? null : "required");
export const validateName = (value: string) =>
  required(value) ?? (value.trim().length <= 100 ? null : "nameTooLong");
/** Meta's ids are numbers. It is easy to paste the phone itself, or its name. */
export const validateMetaId = (value: string) =>
  required(value) ?? (/^\d{5,25}$/.test(value.trim()) ? null : "notAnId");
export const validateToken = (value: string) =>
  required(value) ?? (/^\S{20,1000}$/.test(value.trim()) ? null : "notAToken");

export const officialDeviceValidators: ValidationSchema<OfficialDeviceForm> = {
  name: validateName,
  token: validateToken,
  businessId: validateMetaId,
  phoneId: validateMetaId,
};

export const toRegisterInput = (
  form: OfficialDeviceForm,
): RegisterOfficialDeviceInput => ({
  name: form.name.trim(),
  token: form.token.trim(),
  businessId: form.businessId.trim(),
  phoneId: form.phoneId.trim(),
});

const FIELD_BY_CODE: Partial<Record<string, keyof OfficialDeviceForm>> = {
  [ErrorCodes.DEVICE_NAME_TAKEN]: "name",
  [ErrorCodes.OFFICIAL_TOKEN_INVALID]: "token",
  [ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS]: "token",
  [ErrorCodes.OFFICIAL_PHONE_NOT_FOUND]: "phoneId",
  [ErrorCodes.OFFICIAL_ALREADY_REGISTERED]: "phoneId",
};

/** The field that an answer of the API is about. */
export const fieldOfError = (
  error: unknown,
): keyof OfficialDeviceForm | undefined =>
  error instanceof AppError ? FIELD_BY_CODE[error.code] : undefined;

/** Nobody knows whether the device was created. A failure of the API itself says
 *  nothing: Meta, for example, can fail before or after it, and then undoing it
 *  can fail too. The only one that always comes before is `OFFICIAL_DISABLED`. */
export const isOutcomeUnknown = (error: unknown): boolean =>
  hadNoAnswer(error) &&
  !(error instanceof AppError && error.code === ErrorCodes.OFFICIAL_DISABLED);
