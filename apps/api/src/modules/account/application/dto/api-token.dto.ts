import { z } from "zod";
import { API_TOKEN_SCOPES } from "@pingo/shared-types";

// A phone in any mask becomes digits, and a chat id (with an @) stays as it is:
// the two forms a send is compared against.
const allowedRecipient = z
  .string()
  .trim()
  .transform((value) =>
    value.includes("@") ? value : value.replace(/\D/g, ""),
  )
  .pipe(z.string().regex(/^(\d{8,15}|[^@\s]+@(lid|s\.whatsapp\.net|g\.us))$/));

const unique = <T>(values: T[]): T[] => [...new Set(values)];

export const CreateApiTokenDTOSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    scopes: z.array(z.enum(API_TOKEN_SCOPES)).min(1).transform(unique),
    deviceIds: z.array(z.string().uuid()).max(50).transform(unique),
    allowedRecipients: z.array(allowedRecipient).max(100).transform(unique),
    allowMediaUrls: z.boolean(),
  })
  .strict();

export type CreateApiTokenDTO = z.infer<typeof CreateApiTokenDTOSchema>;
