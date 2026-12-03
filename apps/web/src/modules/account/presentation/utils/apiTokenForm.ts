import type { ValidationSchema } from "@/shared/hooks/useFormState";
import type {
  ApiTokenRecipientRule,
  ApiTokenScope,
  CreateApiTokenInput,
} from "@/modules/account/domain/entities/ApiToken";

export type ApiTokenForm = {
  name: string;
  scopes: ApiTokenScope[];
  /** The one device it works with. */
  deviceId: string;
  /** Who it may send to. */
  recipientRule: ApiTokenRecipientRule;
  /** Whether it may send a file from a link it chooses. */
  allowMediaUrls: boolean;
};

/** The safest token is the default: it can only read, and once it may send,
 *  only to who already wrote. */
export const INITIAL_API_TOKEN_FORM: ApiTokenForm = {
  name: "",
  scopes: ["read"],
  deviceId: "",
  recipientRule: "known",
  allowMediaUrls: false,
};

export const apiTokenValidators: ValidationSchema<ApiTokenForm> = {
  name: (value) => (value.trim() ? null : "required"),
  scopes: (value) => (value.length > 0 ? null : "required"),
  deviceId: (value) => (value ? null : "required"),
};

export function buildApiTokenInput(form: ApiTokenForm): CreateApiTokenInput {
  // These fields are hidden without the send scope, so they do not count.
  const canSend = form.scopes.includes("send");
  return {
    name: form.name.trim(),
    scopes: form.scopes,
    deviceIds: [form.deviceId],
    recipientRule: canSend ? form.recipientRule : "known",
    allowMediaUrls: canSend && form.allowMediaUrls,
  };
}
