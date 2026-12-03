import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import { makeCredentials } from "./official.factory";

// What these keep depends on SQL, so specs only script their answers. By
// default there is a device, and nothing else.

export const mockOfficialAccountsRepository = () => ({
  register: vi
    .fn<IOfficialAccountsRepository["register"]>()
    .mockResolvedValue("device-1"),
  findCredentials: vi
    .fn<IOfficialAccountsRepository["findCredentials"]>()
    .mockResolvedValue(makeCredentials()),
  updateToken: vi
    .fn<IOfficialAccountsRepository["updateToken"]>()
    .mockResolvedValue(undefined),
  listExpiringTokensInternal: vi
    .fn<IOfficialAccountsRepository["listExpiringTokensInternal"]>()
    .mockResolvedValue([]),
  renewTokenInternal: vi
    .fn<IOfficialAccountsRepository["renewTokenInternal"]>()
    .mockResolvedValue(true),
  delete: vi
    .fn<IOfficialAccountsRepository["delete"]>()
    .mockResolvedValue(false),
  listAccounts: vi
    .fn<IOfficialAccountsRepository["listAccounts"]>()
    .mockResolvedValue([
      {
        officialAccountId: "official-account-1",
        wabaId: "100",
        deviceIds: ["device-1"],
      },
    ]),
  findCredentialsInternal: vi
    .fn<IOfficialAccountsRepository["findCredentialsInternal"]>()
    .mockResolvedValue(makeCredentials()),
  findAccountCredentialsInternal: vi
    .fn<IOfficialAccountsRepository["findAccountCredentialsInternal"]>()
    .mockResolvedValue(makeCredentials()),
  findByPhoneNumberInternal: vi
    .fn<IOfficialAccountsRepository["findByPhoneNumberInternal"]>()
    .mockResolvedValue({ accountId: "account-1", deviceId: "device-1" }),
  findAccountByWabaInternal: vi
    .fn<IOfficialAccountsRepository["findAccountByWabaInternal"]>()
    .mockResolvedValue("official-account-1"),
  setStatusInternal: vi
    .fn<IOfficialAccountsRepository["setStatusInternal"]>()
    .mockResolvedValue(undefined),
  recoverInternal: vi
    .fn<IOfficialAccountsRepository["recoverInternal"]>()
    .mockResolvedValue(undefined),
  listSiblingsInternal: vi
    .fn<IOfficialAccountsRepository["listSiblingsInternal"]>()
    .mockResolvedValue(["device-1", "device-2"]),
  markWebhookReceivedInternal: vi
    .fn<IOfficialAccountsRepository["markWebhookReceivedInternal"]>()
    .mockResolvedValue(undefined),
  saveHealthInternal: vi
    .fn<IOfficialAccountsRepository["saveHealthInternal"]>()
    .mockResolvedValue(undefined),
  claimHealthChecksInternal:
    vi.fn<IOfficialAccountsRepository["claimHealthChecksInternal"]>(),
  requestHealthChecksInternal: vi
    .fn<IOfficialAccountsRepository["requestHealthChecksInternal"]>()
    .mockResolvedValue(undefined),
  existsInternal: vi.fn<IOfficialAccountsRepository["existsInternal"]>(),
});

export const mockOfficialInboxRepository = () => ({
  saveEvent: vi
    .fn<IOfficialInboxRepository["saveEvent"]>()
    .mockResolvedValue("event-1"),
  findPendingEvent: vi
    .fn<IOfficialInboxRepository["findPendingEvent"]>()
    .mockResolvedValue(null),
  completeEvent: vi
    .fn<IOfficialInboxRepository["completeEvent"]>()
    .mockResolvedValue(undefined),
  claimPendingEvents: vi.fn<IOfficialInboxRepository["claimPendingEvents"]>(),
  failEvent: vi.fn<IOfficialInboxRepository["failEvent"]>(),
  reopenEvent: vi.fn<IOfficialInboxRepository["reopenEvent"]>(),
  eventState: vi.fn<IOfficialInboxRepository["eventState"]>(),
  purgeEvents: vi.fn<IOfficialInboxRepository["purgeEvents"]>(),
  saveInbound: vi
    .fn<IOfficialInboxRepository["saveInbound"]>()
    .mockResolvedValue(undefined),
  saveReaction: vi
    .fn<IOfficialInboxRepository["saveReaction"]>()
    .mockResolvedValue(undefined),
  applyStatus: vi
    .fn<IOfficialInboxRepository["applyStatus"]>()
    .mockResolvedValue(true),
  changeIdentity: vi
    .fn<IOfficialInboxRepository["changeIdentity"]>()
    .mockResolvedValue(true),
  findLastUnread: vi
    .fn<IOfficialInboxRepository["findLastUnread"]>()
    .mockResolvedValue(null),
  markRead: vi.fn<IOfficialInboxRepository["markRead"]>().mockResolvedValue(0),
  findRaw: vi.fn<IOfficialInboxRepository["findRaw"]>().mockResolvedValue(null),
});

export const mockOfficialOutboxRepository = () => ({
  findById: vi
    .fn<IOfficialOutboxRepository["findById"]>()
    .mockResolvedValue(null),
  findByIdempotencyKey: vi
    .fn<IOfficialOutboxRepository["findByIdempotencyKey"]>()
    .mockResolvedValue(null),
  enqueue: vi.fn<IOfficialOutboxRepository["enqueue"]>(),
  openChat: vi.fn<IOfficialOutboxRepository["openChat"]>(),
  claimNext: vi
    .fn<IOfficialOutboxRepository["claimNext"]>()
    .mockResolvedValue(null),
  nextAttemptAt: vi
    .fn<IOfficialOutboxRepository["nextAttemptAt"]>()
    .mockResolvedValue(null),
  complete: vi
    .fn<IOfficialOutboxRepository["complete"]>()
    .mockResolvedValue(undefined),
  reschedule: vi
    .fn<IOfficialOutboxRepository["reschedule"]>()
    .mockResolvedValue(undefined),
  fail: vi.fn<IOfficialOutboxRepository["fail"]>().mockResolvedValue(undefined),
  markUncertain: vi
    .fn<IOfficialOutboxRepository["markUncertain"]>()
    .mockResolvedValue(undefined),
  settleStale: vi.fn<IOfficialOutboxRepository["settleStale"]>(),
  listOverdue: vi.fn<IOfficialOutboxRepository["listOverdue"]>(),
  purge: vi.fn<IOfficialOutboxRepository["purge"]>(),
  saveMedia: vi
    .fn<IOfficialOutboxRepository["saveMedia"]>()
    .mockResolvedValue(undefined),
  hasMedia: vi
    .fn<IOfficialOutboxRepository["hasMedia"]>()
    .mockResolvedValue(true),
  purgeMedia: vi.fn<IOfficialOutboxRepository["purgeMedia"]>(),
});

export const mockMessageTemplatesRepository = () => ({
  list: vi.fn<IMessageTemplatesRepository["list"]>().mockResolvedValue([]),
  find: vi.fn<IMessageTemplatesRepository["find"]>().mockResolvedValue(null),
  lastSync: vi
    .fn<IMessageTemplatesRepository["lastSync"]>()
    .mockResolvedValue(null),
  startSync: vi.fn<IMessageTemplatesRepository["startSync"]>(),
  requestAnotherSync:
    vi.fn<IMessageTemplatesRepository["requestAnotherSync"]>(),
  lastSyncs: vi
    .fn<IMessageTemplatesRepository["lastSyncs"]>()
    .mockResolvedValue(new Map()),
  listByAccount: vi
    .fn<IMessageTemplatesRepository["listByAccount"]>()
    .mockResolvedValue([]),
  countSends: vi
    .fn<IMessageTemplatesRepository["countSends"]>()
    .mockResolvedValue(new Map()),
  findPageToFetch: vi
    .fn<IMessageTemplatesRepository["findPageToFetch"]>()
    .mockResolvedValue(null),
  savePage: vi
    .fn<IMessageTemplatesRepository["savePage"]>()
    .mockResolvedValue(true),
  listPendingPages: vi.fn<IMessageTemplatesRepository["listPendingPages"]>(),
  failSync: vi.fn<IMessageTemplatesRepository["failSync"]>(),
  endSync: vi
    .fn<IMessageTemplatesRepository["endSync"]>()
    .mockResolvedValue(undefined),
  reopenSync: vi.fn<IMessageTemplatesRepository["reopenSync"]>(),
  syncState: vi.fn<IMessageTemplatesRepository["syncState"]>(),
  applyChange: vi
    .fn<IMessageTemplatesRepository["applyChange"]>()
    .mockResolvedValue(undefined),
  purgeSyncs: vi.fn<IMessageTemplatesRepository["purgeSyncs"]>(),
  listStaleInternal: vi
    .fn<IMessageTemplatesRepository["listStaleInternal"]>()
    .mockResolvedValue([]),
});
