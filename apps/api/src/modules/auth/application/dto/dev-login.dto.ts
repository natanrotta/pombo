import { z } from "zod";

export const DevImpersonateDTOSchema = z.object({
  userId: z.string().uuid("Invalid user id"),
});

export type DevImpersonateDTO = z.infer<typeof DevImpersonateDTOSchema>;
