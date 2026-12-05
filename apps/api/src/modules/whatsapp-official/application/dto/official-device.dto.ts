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

/** The code of the login with Facebook (a configuration of system-user
 *  token): it can be long, never with a space. */
const loginCode = z.string().trim().min(20).max(2000).regex(/^\S+$/);

/** What a new login with Facebook gave: the only way to replace a token. */
export const UpdateOfficialCredentialsDTOSchema = z
  .object({ code: loginCode })
  .strict();

export type UpdateOfficialCredentialsDTO = z.infer<
  typeof UpdateOfficialCredentialsDTOSchema
>;

export const ListSignupNumbersDTOSchema = z
  .object({ code: loginCode })
  .strict();

export type ListSignupNumbersDTO = z.infer<typeof ListSignupNumbersDTOSchema>;

const signupNumber = {
  name: z.string().trim().min(1).max(100),
  businessId: metaId,
  phoneId: metaId,
};

/** The number, with the login's code (Meta's window said which number) or
 *  with the login that the listing kept (`signupId`). */
export const OfficialSignupDTOSchema = z.union([
  z.object({ ...signupNumber, code: loginCode }).strict(),
  z.object({ ...signupNumber, signupId: z.string().uuid() }).strict(),
]);

export type OfficialSignupDTO = z.infer<typeof OfficialSignupDTOSchema>;
