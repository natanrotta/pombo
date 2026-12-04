import { z } from "zod";

/** Meta's ids are numbers, too long for a number. */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/);

/** What `RegisterOfficialDeviceUseCase` takes: the login's token, already
 *  exchanged. No request carries it. */
export interface RegisterOfficialDeviceDTO {
  name: string;
  token: string;
  businessId: string;
  phoneId: string;
}

/** What the login with Facebook gives: never with a space. */
const loginField = z.string().trim().min(20).max(2000).regex(/^\S+$/);

/** What a new login with Facebook gave: the only way to replace a token. */
export const UpdateOfficialCredentialsDTOSchema = z
  .object({ accessToken: loginField })
  .strict();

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
