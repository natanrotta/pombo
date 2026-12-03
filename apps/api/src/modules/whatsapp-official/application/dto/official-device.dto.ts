import { z } from "zod";

/** Meta's ids are numbers, too long for a number. */
const metaId = z
  .string()
  .trim()
  .regex(/^\d{5,25}$/);

const tokenField = z.string().trim().min(20).max(1000).regex(/^\S+$/);

export const UpdateOfficialCredentialsDTOSchema = z
  .object({ token: tokenField })
  .strict();

/** A number to register, with a token that lasts: what the login gave once
 *  exchanged (`OfficialSignupUseCase`). */
export interface RegisterOfficialDeviceDTO {
  name: string;
  token: string;
  businessId: string;
  phoneId: string;
}

/** What the login with Facebook gives: it can be bigger than a token typed by
 *  hand, never with a space. */
const loginField = z.string().trim().min(20).max(2000).regex(/^\S+$/);

/** The login's code, of a configuration of system-user token. */
export const ListSignupNumbersDTOSchema = z
  .object({ code: loginField })
  .strict();

/** The id that `POST /signup/numbers` gave to the login it kept. */
const signupId = z.string().uuid();

export const OfficialSignupDTOSchema = z.union([
  z
    .object({
      name: z.string().trim().min(1).max(100),
      code: loginField,
      businessId: metaId,
      phoneId: metaId,
    })
    .strict(),
  z
    .object({
      name: z.string().trim().min(1).max(100),
      signupId,
      businessId: metaId,
      phoneId: metaId,
    })
    .strict(),
]);

export type ListSignupNumbersDTO = z.infer<typeof ListSignupNumbersDTOSchema>;

export type OfficialSignupDTO = z.infer<typeof OfficialSignupDTOSchema>;
