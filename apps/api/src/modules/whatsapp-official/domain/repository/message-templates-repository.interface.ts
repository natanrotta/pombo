import type { TemplateSyncDTO } from "@pingo/shared-types";
import type { MessageTemplate } from "../entity/message-template.entity";
import type { MetaTemplate } from "../provider/meta-cloud-api.interface";

/** What Meta says that changed in one template. */
export type TemplateChange = Partial<
  Pick<MetaTemplate, "status" | "quality" | "category" | "rejectedReason">
>;

/** The templates belong to a WABA, and so to all its devices. */
export interface IMessageTemplatesRepository {
  // ── The caller has resolved the device, and its WABA ────────────────────
  list(officialAccountId: string): Promise<MessageTemplate[]>;
  find(officialAccountId: string, id: string): Promise<MessageTemplate | null>;
  /** How the last import ended; null before the first one. */
  lastSync(officialAccountId: string): Promise<TemplateSyncDTO | null>;
  /** The last import of each WABA that had one. */
  lastSyncs(
    officialAccountIds: string[],
  ): Promise<Map<string, TemplateSyncDTO>>;
  /**
   * Saves a whole import, in one transaction: every template Meta has, and
   * as removed what it no longer has. What a webhook said about a template
   * after `startedAt` is newer than the import, and stays. Null when the WABA
   * is gone.
   */
  saveImport(
    officialAccountId: string,
    templates: MetaTemplate[],
    startedAt: Date,
    now: Date,
  ): Promise<TemplateSyncDTO | null>;
  /** An import that Meta refused (`reason`, a `MetaErrorReason`): the
   *  templates stay as they were. Null when the WABA is gone. */
  failImport(
    officialAccountId: string,
    reason: string,
    now: Date,
  ): Promise<TemplateSyncDTO | null>;

  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** The templates of every WABA of the account, or of one, by name; at most
   *  `limit`. */
  listByAccount(
    accountId: string,
    officialAccountId: string | null,
    limit: number,
  ): Promise<MessageTemplate[]>;
  /** How many messages each template has had since `since`, failed ones left
   *  out: of one device, or of every one. By template id. */
  countSends(
    accountId: string,
    since: Date,
    deviceId: string | null,
  ): Promise<Map<string, number>>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Nothing, without a template that Pingo knows. */
  applyChange(
    wabaId: string,
    metaTemplateId: string,
    change: TemplateChange,
  ): Promise<void>;
}
