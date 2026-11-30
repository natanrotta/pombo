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

export type TemplatePageKind = "fetch" | "save";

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

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Null when the sync is over, or when this page is already here. */
  findPageToFetch(work: TemplatePageWork): Promise<TemplateSync | null>;
  savePage(work: TemplatePageWork, page: MetaTemplatesPage): Promise<void>;
  /**
   * Saves the templates of a page, once. The one that completes the sync also
   * marks as removed what no page had, which is why a sync that stops halfway
   * removes nothing. What a webhook said about a template since the sync
   * started is newer than the page, and stays.
   */
  applyPage(work: TemplatePageWork, now: Date): Promise<void>;
  /** The pages that a running sync still needs. */
  claimPendingPages(
    kind: TemplatePageKind,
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
}
