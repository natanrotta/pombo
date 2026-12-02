import { z } from "zod";
import { WAITING_LIMITS, type WaitingSettings } from "@pingo/shared-types";

export type { RegisterDeviceResponseDTO } from "@pingo/shared-types";

export const RegisterDeviceDTOSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

// An http(s) URL, or null to clear the hook. Absent key = leave unchanged.
const webhookUrlField = z
  .string()
  .url()
  .refine((v) => /^https?:\/\//i.test(v), {
    message: "Webhook URL must use http(s)",
  })
  .nullable()
  .optional();

// The Standard Webhooks format: the key is 24 to 64 bytes, in plain base64. A
// secret in base64url would sign with another key, so it is refused here
// instead of failing on every delivery.
const RECEIVER_SECRET = /^whsec_([A-Za-z0-9+/]+={0,2})$/;

const receiverSecretField = z
  .string()
  .trim()
  .refine(
    (value) => {
      const encoded = RECEIVER_SECRET.exec(value)?.[1];
      if (!encoded || encoded.length % 4 !== 0) return false;
      const { length } = Buffer.from(encoded, "base64");
      return length >= 24 && length <= 64;
    },
    { message: "Use the whsec_ secret given by the receiver (base64)" },
  )
  .nullable()
  .optional();

const waitingField = (field: keyof WaitingSettings) => {
  const { min, max } = WAITING_LIMITS[field];
  return z.number().int().min(min).max(max).optional();
};

export const UpdateDeviceWebhooksDTOSchema = z
  .object({
    onConnect: webhookUrlField,
    onDisconnect: webhookUrlField,
    onReceive: webhookUrlField,
    onMessageStatus: webhookUrlField,
    onSend: webhookUrlField,
    onAlert: webhookUrlField,
    onWaiting: webhookUrlField,
    onComment: webhookUrlField,
    onMention: webhookUrlField,
    onReceiveSecret: receiverSecretField,
    onWaitingSecret: receiverSecretField,
    waiting: z
      .object({
        maxChats: waitingField("maxChats"),
        maxWaitMinutes: waitingField("maxWaitMinutes"),
        messagesPerChat: waitingField("messagesPerChat"),
      })
      .strict()
      .optional(),
  })
  .strict();

export const UpdateDeviceSettingsDTOSchema = z
  .object({ requireApproval: z.boolean() })
  .strict();

// Stored and sent as digits: WhatsApp has no use for the mask.
export const RequestPairingCodeDTOSchema = z.object({
  phone: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .pipe(z.string().min(8).max(15)),
});

export type RegisterDeviceDTO = z.infer<typeof RegisterDeviceDTOSchema>;
export type UpdateDeviceSettingsDTO = z.infer<
  typeof UpdateDeviceSettingsDTOSchema
>;
export type UpdateDeviceWebhooksDTO = z.infer<
  typeof UpdateDeviceWebhooksDTOSchema
>;
