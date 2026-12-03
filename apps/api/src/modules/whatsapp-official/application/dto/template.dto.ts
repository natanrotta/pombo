import { z } from "zod";

/** `GET /official/templates?deviceId=`: every official device, or the WABA of one. */
export const ListAccountTemplatesQuerySchema = z
  .object({ deviceId: z.string().uuid().optional() })
  .strict();

/** `POST /official/templates/sync`. */
export const SyncAccountTemplatesDTOSchema = z
  .object({ deviceId: z.string().uuid().optional() })
  .strict();

export type ListAccountTemplatesQuery = z.infer<
  typeof ListAccountTemplatesQuerySchema
>;
