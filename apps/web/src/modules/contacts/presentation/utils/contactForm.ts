import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import type {
  Contact,
  CreateContactInput,
  UpdateContactInput,
} from "@/modules/contacts/domain/entities/Contact";
import { sameTagIds } from "@/modules/contacts/presentation/utils/contactTags";
import { maskPhoneBr } from "@/shared/utils/phone";

/** The country a phone is read in when none is chosen (the API's too). */
export const DEFAULT_COUNTRY = "BR";

export interface ContactFormValues extends Record<string, unknown> {
  name: string;
  email: string;
  /** As typed, in any mask. */
  phone: string;
  /** ISO 3166 region the phone is read in. */
  country: string;
  tagIds: string[];
}

export type ContactField = "name" | "email" | "phone";

/** The i18n keys (namespace `contacts`) of what is wrong, by field. `form`
 *  is the rule of the whole contact: an e-mail or a phone. */
export type ContactFormErrors = Partial<Record<ContactField | "form", string>>;

/** Loose on purpose: the API has the last word (`CONTACT_INVALID_EMAIL`). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emptyContactForm(): ContactFormValues {
  return {
    name: "",
    email: "",
    phone: "",
    country: DEFAULT_COUNTRY,
    tagIds: [],
  };
}

/** The form of a saved contact. A Brazilian number gets its mask back. */
export function contactFormOf(contact: Contact): ContactFormValues {
  const { phone } = contact;
  return {
    name: contact.name,
    email: contact.email ?? "",
    phone: phone
      ? phone.country === DEFAULT_COUNTRY
        ? maskPhoneBr(phone.nationalNumber)
        : phone.nationalNumber
      : "",
    country: phone?.country ?? DEFAULT_COUNTRY,
    tagIds: contact.tags.map(({ id }) => id),
  };
}

export function validateContactForm(
  values: ContactFormValues,
): ContactFormErrors {
  const errors: ContactFormErrors = {};
  const email = values.email.trim();
  if (!values.name.trim()) errors.name = "form.errors.nameRequired";
  if (email && !EMAIL.test(email)) errors.email = "form.errors.emailInvalid";
  if (!email && !values.phone.trim()) {
    errors.form = "form.errors.needsEmailOrPhone";
  }
  return errors;
}

const phoneOf = (values: ContactFormValues) => ({
  number: values.phone.trim(),
  country: values.country,
});

export function toCreateInput(values: ContactFormValues): CreateContactInput {
  const email = values.email.trim();
  return {
    name: values.name.trim(),
    ...(email ? { email } : {}),
    ...(values.phone.trim() ? { phone: phoneOf(values) } : {}),
    ...(values.tagIds.length > 0 ? { tagIds: values.tagIds } : {}),
  };
}

/** Only what changed: what is absent stays, an emptied field is `null`. */
export function toUpdateInput(
  initial: ContactFormValues,
  values: ContactFormValues,
): UpdateContactInput {
  const input: UpdateContactInput = {};
  const name = values.name.trim();
  if (name !== initial.name.trim()) input.name = name;
  const email = values.email.trim();
  if (email !== initial.email.trim()) input.email = email || null;
  const phone = values.phone.trim();
  const initialPhone = initial.phone.trim();
  if (phone) {
    // The country counts only with a number to read in it.
    if (phone !== initialPhone || values.country !== initial.country) {
      input.phone = phoneOf(values);
    }
  } else if (initialPhone) {
    input.phone = null;
  }
  if (!sameTagIds(initial.tagIds, values.tagIds)) input.tagIds = values.tagIds;
  return input;
}

/** The refusals the form says beside a field, by code. */
const FIELD_ERRORS: Readonly<
  Record<string, { field: ContactField | "form"; key: string }>
> = {
  [ErrorCodes.CONTACT_EMAIL_TAKEN]: {
    field: "email",
    key: "form.errors.emailTaken",
  },
  [ErrorCodes.CONTACT_INVALID_EMAIL]: {
    field: "email",
    key: "form.errors.emailInvalid",
  },
  [ErrorCodes.CONTACT_PHONE_TAKEN]: {
    field: "phone",
    key: "form.errors.phoneTaken",
  },
  [ErrorCodes.CONTACT_INVALID_PHONE]: {
    field: "phone",
    key: "form.errors.phoneInvalid",
  },
  [ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE]: {
    field: "form",
    key: "form.errors.needsEmailOrPhone",
  },
};

/** Where a refusal of the API goes in the form; `null` for any other error,
 *  which is said in a toast. */
export function contactErrorOf(
  error: unknown,
): { field: ContactField | "form"; key: string } | null {
  return error instanceof AppError ? (FIELD_ERRORS[error.code] ?? null) : null;
}
