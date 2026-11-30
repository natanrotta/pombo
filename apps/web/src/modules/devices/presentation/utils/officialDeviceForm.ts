import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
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

const required = (value: string) => (value.trim() ? null : "required");
/** Meta's ids are numbers. It is easy to paste the phone itself, or its name. */
const metaId = (value: string) =>
  required(value) ?? (/^\d+$/.test(value.trim()) ? null : "notAnId");

export const officialDeviceValidators: ValidationSchema<OfficialDeviceForm> = {
  name: required,
  token: required,
  businessId: metaId,
  phoneId: metaId,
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
