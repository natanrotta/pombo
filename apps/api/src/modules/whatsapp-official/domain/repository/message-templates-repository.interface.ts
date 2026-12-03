import type { TemplateSyncDTO } from "@pingo/shared-types";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type { MessageTemplate } from "../entity/message-template.entity";
import type {
  MetaTemplate,
  MetaTemplatesPage,
} from "../provider/meta-cloud-api.interface";
import type { TemplatePageWork } from "../value-object/official-queues";

/** What Meta says that changed in one template. */
export type TemplateChange = Partial<
  Pick<MetaTemplate, "status" | "quality" | "category" | "rejectedReason">
>;

export interface TemplateSync {
  officialAccountId: string;
  /** Where the asked page starts; null for the first one. */
  cursor: string | null;
}

/** The templates belong to a WABA, and so to all its devices. */
export interface IMessageTemplatesRepository {
  // ── The caller has resolved the device, and its WABA ────────────────────
  list(officialAccountId: string): Promise<MessageTemplate[]>;
  find(officialAccountId: string, id: string): Promise<MessageTemplate | null>;
  lastSync(officialAccountId: string): Promise<TemplateSyncDTO | null>;
  /** The one that is already running, when there is one. */
  startSync(
    officialAccountId: string,
    now: Date,
  ): Promise<{ id: string; isNew: boolean; sync: TemplateSyncDTO }>;

  /** When the one that is running ends, another one starts. False when none is
   *  running. */
  requestAnotherSync(officialAccountId: string): Promise<boolean>;
  /** The newest import of each WABA that had one. */
  lastSyncs(
    officialAccountIds: string[],
  ): Promise<Map<string, TemplateSyncDTO>>;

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
  /** Null when the sync is over, or when this is not its next page. */
  findPageToFetch(work: TemplatePageWork): Promise<TemplateSync | null>;
  /**
   * Saves the templates of a page, once, and moves the sync to the next one.
   * False when another job already did, or when the sync is over. The last page
   * also marks as removed what no page had, which is why a sync that stops
   * halfway removes nothing. What a webhook said about a template since the sync
   * started is newer than the page, and stays.
   */
  savePage(
    work: TemplatePageWork,
    page: MetaTemplatesPage,
    now: Date,
  ): Promise<boolean>;
  /** The next page of each running sync. */
  listPendingPages(
    before: Date,
    limit: number,
  ): Promise<{ work: TemplatePageWork; since: Date }[]>;
  failSync(failure: QueueFailure<TemplatePageWork>, now: Date): Promise<void>;
  /** Meta refused it, for example because of the token: the reason is for who
   *  asked, and nobody has to redrive it. */
  endSync(syncId: string, reason: string, now: Date): Promise<void>;
  reopenSync(syncId: string, now: Date): Promise<boolean>;
  syncState(syncId: string): Promise<WorkState>;
  /** Nothing, without a template that Pingo knows. */
  applyChange(
    wabaId: string,
    metaTemplateId: string,
    change: TemplateChange,
  ): Promise<void>;
  purgeSyncs(before: Date): Promise<number>;
  /** The WABAs with a device that works (active, or waiting for Meta's first
   *  webhook) that never had an import, or whose newest one is due again: the
   *  oldest first. */
  listStaleInternal(due: StaleSyncCutoffs, limit: number): Promise<string[]>;
}

/** When the newest import of a WABA is due again. */
export interface StaleSyncCutoffs {
  /** Any import that started before it. */
  startedBefore: Date;
  /** A failed one that ended before it, unless it failed for one of
   *  `waitingReasons`: those wait for `startedBefore`. */
  failedBefore: Date;
  waitingReasons: readonly string[];
}
