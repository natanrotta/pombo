import { ConflictError, NotFoundError, ValidationError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export const contactNotFound = (): NotFoundError =>
  new NotFoundError(
    "Contact not found",
    undefined,
    ErrorCodes.CONTACT_NOT_FOUND,
  );

export const tagNotFound = (): NotFoundError =>
  new NotFoundError("Tag not found", undefined, ErrorCodes.TAG_NOT_FOUND);

export const contactEmailTaken = (): ConflictError =>
  new ConflictError(
    "A contact already has this e-mail",
    undefined,
    ErrorCodes.CONTACT_EMAIL_TAKEN,
  );

export const contactPhoneTaken = (): ConflictError =>
  new ConflictError(
    "A contact already has this phone",
    undefined,
    ErrorCodes.CONTACT_PHONE_TAKEN,
  );

export const tagLabelTaken = (): ConflictError =>
  new ConflictError(
    "A tag already has this label",
    undefined,
    ErrorCodes.TAG_LABEL_TAKEN,
  );

export const contactInvalidPhone = (): ValidationError =>
  new ValidationError(
    "Invalid phone",
    undefined,
    ErrorCodes.CONTACT_INVALID_PHONE,
  );

export const contactNeedsEmailOrPhone = (): ValidationError =>
  new ValidationError(
    "A contact needs an e-mail or a phone",
    undefined,
    ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE,
  );
