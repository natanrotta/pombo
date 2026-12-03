import { z } from "zod";
import { DEVICE_WEBHOOK_HOOKS } from "@pingo/shared-types";

export type { TestWebhookResponseDTO } from "@pingo/shared-types";

export const TestWebhookDTOSchema = z
  .object({ hook: z.enum(DEVICE_WEBHOOK_HOOKS) })
  .strict();

export type TestWebhookDTO = z.infer<typeof TestWebhookDTOSchema>;
