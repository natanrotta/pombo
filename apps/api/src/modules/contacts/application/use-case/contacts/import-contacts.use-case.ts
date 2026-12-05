import { inject, injectable } from "tsyringe";
import {
  type ErrorCode,
  type ImportContactKeptDTO,
  type ImportContactKeptField,
  type ImportContactRejectionDTO,
  type ImportContactRowDTO,
  type ImportContactsResultDTO,
  MAX_CONTACTS_PER_BATCH,
  MAX_NEW_TAGS_PER_IMPORT,
  type TagColor,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import {
  emailField,
  MAX_CONTACT_NAME,
} from "@modules/contacts/application/dto/contact.dto";
import { MAX_TAG_LABEL } from "@modules/contacts/application/dto/tag.dto";
import {
  contactNotFound,
  contactPhoneTaken,
} from "@modules/contacts/application/service/contact-errors";
import type { Contact } from "@modules/contacts/domain/entity/contact.entity";
import type { IContactsRepository } from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";
import {
  type Phone,
  parsePhone,
} from "@modules/contacts/domain/value-object/phone";
import { AppError, ValidationError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface ImportContactsInput {
  accountId: string;
  rows: ImportContactRowDTO[];
  source: "MCP" | "API";
}

/** A tag an import names and the account does not have yet. */
const NEW_TAG_COLOR: TagColor = "gray";

/** One contact of the batch: the lines with the same e-mail (or, with none,
 *  the same phone) are one. */
interface ImportItem {
  indexes: number[];
  name?: string;
  email: string | null;
  phone: Phone | null;
  labels: string[];
  /** A later line of this contact said otherwise: the first line wins. */
  dropped: Set<ImportContactKeptField>;
}

type ReadLine = ImportItem | { index: number; code: ErrorCode };

/** A conflict with another contact, or a contact deleted while the import
 *  ran, rejects the line; anything else stops the import. */
const LINE_CONFLICTS = new Set<string>([
  ErrorCodes.CONTACT_EMAIL_TAKEN,
  ErrorCodes.CONTACT_PHONE_TAKEN,
  ErrorCodes.CONTACT_NOT_FOUND,
]);

/** Enough to tell the caller; the full list could fill a model's context. */
const MAX_IGNORED_TAGS_REPORTED = 100;

/** As many tags as a contact takes from the dashboard. */
const MAX_LABELS_PER_LINE = 50;

const isTaken = (error: unknown): error is AppError =>
  error instanceof AppError &&
  (error.code === ErrorCodes.CONTACT_EMAIL_TAKEN ||
    error.code === ErrorCodes.CONTACT_PHONE_TAKEN);

const labelsOf = (tags: string[] = []): string[] => {
  const byKey = new Map<string, string>();
  for (const tag of tags) {
    const label = tag.trim().slice(0, MAX_TAG_LABEL);
    if (label && !byKey.has(label.toLowerCase())) {
      byKey.set(label.toLowerCase(), label);
    }
  }
  return [...byKey.values()];
};

const readLine = (row: ImportContactRowDTO, index: number): ReadLine => {
  let email: string | null = null;
  if (row.email?.trim()) {
    const parsed = emailField.safeParse(row.email);
    if (!parsed.success) {
      return { index, code: ErrorCodes.CONTACT_INVALID_EMAIL };
    }
    email = parsed.data;
  }
  let phone: Phone | null = null;
  if (row.phone?.trim()) {
    phone = parsePhone(row.phone, row.country);
    if (!phone) return { index, code: ErrorCodes.CONTACT_INVALID_PHONE };
  }
  if (!email && !phone) {
    return { index, code: ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE };
  }
  return {
    indexes: [index],
    name: row.name?.trim().slice(0, MAX_CONTACT_NAME) || undefined,
    email,
    phone,
    labels: labelsOf(row.tags).slice(0, MAX_LABELS_PER_LINE),
    dropped: new Set(),
  };
};

/** Stands in for a name until a person or the channel gives one: the part of
 *  the e-mail before "@", else the number. */
const placeholderName = ({ email, phone }: ImportItem): string =>
  (email ? email.slice(0, email.indexOf("@")) : (phone?.e164 ?? "")).slice(
    0,
    MAX_CONTACT_NAME,
  );

/** Lines with the same key (e-mail, else phone) are one; a later line fills
 *  what an earlier one left out, and adds its tags. Lines with different keys
 *  stay apart even when they share the other field: each meets the database on
 *  its own, in order. */
const merge = (into: ImportItem, line: ImportItem): void => {
  into.indexes.push(...line.indexes);
  if (into.name && line.name && into.name !== line.name) {
    into.dropped.add("name");
  }
  if (into.phone && line.phone && into.phone.e164 !== line.phone.e164) {
    into.dropped.add("phone");
  }
  into.name = into.name ?? line.name;
  into.email = into.email ?? line.email;
  into.phone = into.phone ?? line.phone;
  into.labels = labelsOf([...into.labels, ...line.labels]);
};

/**
 * Brings a list of contacts in (up to 500 lines). A line is matched by its
 * e-mail, else by its phone (when that contact has no other e-mail). It only
 * fills what the contact lacks: an import never clears nor replaces an
 * e-mail, a phone or a name a person gave (a name from the channel, or one
 * made up of the e-mail or the number, it does replace), and a deleted contact
 * it names comes back. What it did not apply is reported in `kept`.
 * Its tags are found by label; up to 20 missing ones are created, the others
 * are left out and reported in `ignoredTags`.
 *
 * A bad line is rejected with its position and why; the others go in. Each
 * line is its own write: an error that is not the line's (the database down)
 * stops the import with the lines before it already in, and running it again
 * gives the same result.
 */
@injectable()
export class ImportContactsUseCase {
  constructor(
    @inject(DI_TOKENS.ContactsRepository)
    private readonly contacts: IContactsRepository,
    @inject(DI_TOKENS.TagsRepository)
    private readonly tags: ITagsRepository,
  ) {}

  async execute({
    accountId,
    rows,
    source,
  }: ImportContactsInput): Promise<ImportContactsResultDTO> {
    if (rows.length > MAX_CONTACTS_PER_BATCH) {
      throw new ValidationError(
        `At most ${MAX_CONTACTS_PER_BATCH} contacts per import`,
      );
    }

    const rejected: ImportContactRejectionDTO[] = [];
    const items = new Map<string, ImportItem>();
    rows.forEach((row, index) => {
      const line = readLine(row, index);
      if ("code" in line) {
        rejected.push(line);
        return;
      }
      const key = line.email ?? line.phone?.e164 ?? "";
      const seen = items.get(key);
      if (seen) merge(seen, line);
      else items.set(key, line);
    });

    const labels = labelsOf([...items.values()].flatMap((item) => item.labels));
    const tagIdOf = await this.tagIdsByLabel(accountId, labels);
    const ignoredTags = labels.filter(
      (label) => !tagIdOf.has(label.toLowerCase()),
    );
    const kept: ImportContactKeptDTO[] = [];
    const report = (item: ImportItem, fields: ImportContactKeptField[]) => {
      const all = [...new Set([...item.dropped, ...fields])].sort();
      if (all.length > 0) kept.push({ index: item.indexes[0]!, fields: all });
    };
    let created = 0;
    let updated = 0;
    for (const item of items.values()) {
      const tagIds = item.labels.flatMap(
        (label) => tagIdOf.get(label.toLowerCase()) ?? [],
      );
      try {
        const fields = await this.upsert(accountId, source, item, tagIds);
        if (fields === null) {
          created += 1;
          report(item, []);
          continue;
        }
        updated += 1;
        report(item, fields);
      } catch (error) {
        if (!(error instanceof AppError) || !LINE_CONFLICTS.has(error.code)) {
          throw error;
        }
        for (const index of item.indexes) {
          rejected.push({ index, code: error.code });
        }
      }
    }

    rejected.sort((a, b) => a.index - b.index);
    return {
      created,
      updated,
      rejected,
      kept,
      ignoredTags: ignoredTags.slice(0, MAX_IGNORED_TAGS_REPORTED),
    };
  }

  /** By lower-case label; a label left out by the cap is missing. */
  private async tagIdsByLabel(
    accountId: string,
    labels: string[],
  ): Promise<Map<string, string>> {
    if (labels.length === 0) return new Map();
    const tags = await this.tags.findOrCreateByLabels(
      accountId,
      labels,
      NEW_TAG_COLOR,
      MAX_NEW_TAGS_PER_IMPORT,
    );
    return new Map(tags.map((tag) => [tag.label.toLowerCase(), tag.id]));
  }

  /** null when it created the contact; else the fields the contact kept. */
  private async upsert(
    accountId: string,
    source: ImportContactsInput["source"],
    item: ImportItem,
    tagIds: string[],
  ): Promise<ImportContactKeptField[] | null> {
    const match = await this.find(accountId, item);
    if (match) return this.fill(accountId, match, item, tagIds);
    try {
      await this.contacts.create({
        accountId,
        // A name made up of the e-mail or the number is a placeholder: the
        // channel may still give the real one.
        name: item.name ?? placeholderName(item),
        nameSource: item.name ? "USER" : "CHANNEL",
        email: item.email,
        phone: item.phone,
        tagIds,
        source,
      });
      return null;
    } catch (error) {
      // Only a unique conflict means another import created it meanwhile;
      // then this line updates it instead. Anything else is the import's.
      if (!isTaken(error)) throw error;
      const raced = await this.find(accountId, item);
      if (!raced) throw error;
      return this.fill(accountId, raced, item, tagIds);
    }
  }

  private find(accountId: string, item: ImportItem): Promise<Contact | null> {
    return this.contacts.findForImport(
      accountId,
      item.email,
      item.phone?.e164 ?? null,
    );
  }

  private async fill(
    accountId: string,
    match: Contact,
    item: ImportItem,
    tagIds: string[],
  ): Promise<ImportContactKeptField[]> {
    // Found by the phone, with another e-mail: another person has the number.
    if (item.email && match.email && item.email !== match.email) {
      throw contactPhoneTaken();
    }
    const renamed =
      item.name !== undefined &&
      item.name !== match.name &&
      match.nameSource === "CHANNEL";
    const updated = await this.contacts.update(accountId, match.id, {
      ...(renamed ? { name: item.name, nameSource: "USER" as const } : {}),
      ...(item.email && !match.email ? { email: item.email } : {}),
      ...(item.phone && !match.phone ? { phone: item.phone } : {}),
      addTagIds: tagIds,
      revive: match.isDeleted,
    });
    // Deleted between the read and the write.
    if (!updated) throw contactNotFound();

    const kept: ImportContactKeptField[] = [];
    if (
      item.name !== undefined &&
      item.name !== match.name &&
      match.nameSource === "USER"
    ) {
      kept.push("name");
    }
    if (item.phone && match.phone && item.phone.e164 !== match.phone.e164) {
      kept.push("phone");
    }
    return kept;
  }
}
