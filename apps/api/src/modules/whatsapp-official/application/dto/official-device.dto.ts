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

export type RegisterOfficialDeviceDTO = z.infer<
  typeof RegisterOfficialDeviceDTOSchema
>;

/** What the login with Facebook gives: it can be bigger than a token typed by
 *  hand, never with a space. */
const loginField = z.string().trim().min(20).max(2000).regex(/^\S+$/);

/** A token typed by hand, or what a new login with Facebook gave. */
export const UpdateOfficialCredentialsDTOSchema = z.union([
  z.object({ token: tokenField }).strict(),
  z.object({ accessToken: loginField }).strict(),
]);

export type UpdateOfficialCredentialsDTO = z.infer<
  typeof UpdateOfficialCredentialsDTOSchema
>;

export const ListSignupNumbersDTOSchema = z
  .object({ accessToken: loginField })
  .strict();

export const OfficialSignupDTOSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    accessToken: loginField,
    businessId: metaId,
    phoneId: metaId,
  })
  .strict();

export type OfficialSignupDTO = z.infer<typeof OfficialSignupDTOSchema>;
