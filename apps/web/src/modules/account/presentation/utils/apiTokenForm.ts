import type { ValidationSchema } from "@/shared/hooks/useFormState";
import type {
  ApiTokenScope,
  CreateApiTokenInput,
} from "@/modules/account/domain/entities/ApiToken";

export type ApiTokenForm = {
  name: string;
  scopes: ApiTokenScope[];
  /** Empty = every device. */
  deviceIds: string[];
  /** One phone or chat id per line. Empty = anyone. */
  recipients: string;
  /** Whether it may send a file from a link it chooses. */
  allowMediaUrls: boolean;
};

/** The safest token is the default: it can only read. */
export const INITIAL_API_TOKEN_FORM: ApiTokenForm = {
  name: "",
  scopes: ["read"],
  deviceIds: [],
  recipients: "",
  allowMediaUrls: false,
};

const splitRecipients = (value: string): string[] =>
  value
    .split(/[\n,;]/)
    .map((recipient) => recipient.trim())
    .filter(Boolean);

const CHAT_ID = /^[^@\s]+@(s\.whatsapp\.net|lid|g\.us)$/;

/** Mirrors the API, which refuses the whole token for one bad recipient. */
const isRecipient = (value: string): boolean =>
  CHAT_ID.test(value) ||
  (/^[+\d\s().-]+$/.test(value) && /^\d{8,15}$/.test(value.replace(/\D/g, "")));

export const apiTokenValidators: ValidationSchema<ApiTokenForm> = {
  name: (value) => (value.trim() ? null : "required"),
  scopes: (value) => (value.length > 0 ? null : "required"),
  recipients: (value, form) =>
    !form.scopes.includes("send") || splitRecipients(value).every(isRecipient)
      ? null
      : "invalid",
};

export function buildApiTokenInput(form: ApiTokenForm): CreateApiTokenInput {
  // These fields are hidden without the send scope, so they do not count.
  const canSend = form.scopes.includes("send");
  return {
    name: form.name.trim(),
    scopes: form.scopes,
    deviceIds: form.deviceIds,
    allowedRecipients: canSend ? splitRecipients(form.recipients) : [],
    allowMediaUrls: canSend && form.allowMediaUrls,
  };
}
