import {
  Contact,
  type ContactProps,
} from "@modules/contacts/domain/entity/contact.entity";
import { Tag, type TagProps } from "@modules/contacts/domain/entity/tag.entity";

export const makeContact = (overrides: Partial<ContactProps> = {}): Contact =>
  new Contact({
    id: "contact-1",
    accountId: "account-1",
    name: "Ana Souza",
    nameSource: "USER",
    email: "ana@example.com",
    phone: null,
    tags: [],
    source: "MANUAL",
    deletedAt: null,
    createdAt: new Date("2026-01-01T12:00:00Z"),
    updatedAt: new Date("2026-01-02T12:00:00Z"),
    ...overrides,
  });

export const makeTag = (overrides: Partial<TagProps> = {}): Tag =>
  new Tag({
    id: "tag-1",
    accountId: "account-1",
    label: "Lead",
    color: "blue",
    ...overrides,
  });
