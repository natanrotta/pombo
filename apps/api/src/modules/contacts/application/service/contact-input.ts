import type { ContactPhoneInputDTO } from "@pingo/shared-types";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";
import {
  type Phone,
  parsePhone,
} from "@modules/contacts/domain/value-object/phone";
import { contactInvalidPhone, tagNotFound } from "./contact-errors";

/** The phone as typed, in E.164; 422 `CONTACT_INVALID_PHONE` when it is not a
 *  possible number. */
export const readPhone = (input: ContactPhoneInputDTO): Phone => {
  const phone = parsePhone(input.number, input.country);
  if (!phone) throw contactInvalidPhone();
  return phone;
};

/** Every tag must be the account's: another account's id is a 404, as if it
 *  did not exist. */
export const assertAccountTags = async (
  tags: ITagsRepository,
  accountId: string,
  tagIds: string[],
): Promise<void> => {
  if (tagIds.length === 0) return;
  const found = await tags.findByIds(accountId, tagIds);
  if (found.length !== new Set(tagIds).size) throw tagNotFound();
};
