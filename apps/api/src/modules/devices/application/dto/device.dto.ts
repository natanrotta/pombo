import { z } from "zod";
import {
  DEVICE_WEBHOOK_HOOKS,
  type DeviceWebhookHook,
  isAllowedWebhookPort,
  WAITING_LIMITS,
  type WaitingSettings,
} from "@pingo/shared-types";

export type { RegisterDeviceResponseDTO } from "@pingo/shared-types";

const deviceNameField = z.string().trim().min(1).max(100);

export const RegisterDeviceDTOSchema = z.object({
  name: deviceNameField,
  // Off unless asked: importing the history is the phone's work and takes time.
  syncHistory: z.boolean().optional(),
});

export const RenameDeviceDTOSchema = z
  .object({ name: deviceNameField })
  .strict();

// An https URL, or null to clear the hook. Absent key = leave unchanged. What
// the webhook carries (messages, names, numbers) never travels in clear, and
// never to a service port under 1024 but 443.
const webhookUrlField = z
  .string()
  .trim()
  .url()
  .refine((v) => /^https:\/\//i.test(v), {
    message: "Webhook URL must use https",
  })
  .refine((v) => isAllowedWebhookPort(new URL(v)), {
    message: "Webhook URL must use port 443 or 1024 and up",
  })
  .nullable()
  .optional();

const webhookUrlFields = Object.fromEntries(
  DEVICE_WEBHOOK_HOOKS.map((hook) => [hook, webhookUrlField]),
) as Record<DeviceWebhookHook, typeof webhookUrlField>;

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
    ...webhookUrlFields,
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

// Stored and sent as digits: WhatsApp has no use for the mask.
export const RequestPairingCodeDTOSchema = z.object({
  phone: z
    .string()
    .transform((value) => value.replace(/\D/g, ""))
    .pipe(z.string().min(8).max(15)),
});

export type RegisterDeviceDTO = z.infer<typeof RegisterDeviceDTOSchema>;
export type RenameDeviceDTO = z.infer<typeof RenameDeviceDTOSchema>;
export type UpdateDeviceWebhooksDTO = z.infer<
  typeof UpdateDeviceWebhooksDTOSchema
>;
