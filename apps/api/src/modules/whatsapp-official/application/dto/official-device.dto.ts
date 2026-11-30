import { z } from "zod";

/** Meta's ids are numbers, too long for a number. */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/);

const tokenField = z.string().trim().min(20).max(1000).regex(/^\S+$/);

export const RegisterOfficialDeviceDTOSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    token: tokenField,
    businessId: metaId,
    phoneId: metaId,
  })
  .strict();

export const UpdateOfficialCredentialsDTOSchema = z
  .object({ token: tokenField })
  .strict();

export type RegisterOfficialDeviceDTO = z.infer<
  typeof RegisterOfficialDeviceDTOSchema
>;
