import { z } from "zod";
import { TAG_COLORS } from "@pingo/shared-types";

export const MAX_TAG_LABEL = 40;

const labelField = z.string().trim().min(1).max(MAX_TAG_LABEL);

export const CreateTagDTOSchema = z
  .object({ label: labelField, color: z.enum(TAG_COLORS) })
  .strict();

export type CreateTagDTO = z.infer<typeof CreateTagDTOSchema>;

export const UpdateTagDTOSchema = z
  .object({
    label: labelField.optional(),
    color: z.enum(TAG_COLORS).optional(),
  })
  .strict()
  .refine((body) => body.label !== undefined || body.color !== undefined, {
    message: "Nothing to change",
  });

export type UpdateTagDTO = z.infer<typeof UpdateTagDTOSchema>;
