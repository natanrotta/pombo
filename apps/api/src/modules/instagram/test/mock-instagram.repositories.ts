import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import type { IInstagramSendsRepository } from "@modules/instagram/domain/repository/instagram-sends-repository.interface";
import { makeCredentials, makeTarget } from "./instagram.factory";

// What these keep depends on SQL, so specs only script their answers. By
// default there is a device, and nothing else.

export const mockInstagramAccountsRepository = () => ({
  register: vi
    .fn<IInstagramAccountsRepository["register"]>()
    .mockResolvedValue("device-1"),
  findCredentials: vi
    .fn<IInstagramAccountsRepository["findCredentials"]>()
    .mockResolvedValue(makeCredentials()),
  updateToken: vi
    .fn<IInstagramAccountsRepository["updateToken"]>()
    .mockResolvedValue(undefined),
  delete: vi
    .fn<IInstagramAccountsRepository["delete"]>()
    .mockResolvedValue(undefined),
  findCredentialsInternal: vi
    .fn<IInstagramAccountsRepository["findCredentialsInternal"]>()
    .mockResolvedValue(makeCredentials()),
  findByInstagramIdInternal: vi
    .fn<IInstagramAccountsRepository["findByInstagramIdInternal"]>()
    .mockResolvedValue(makeTarget()),
  setStatusInternal: vi
    .fn<IInstagramAccountsRepository["setStatusInternal"]>()
    .mockResolvedValue(undefined),
  recoverInternal: vi
    .fn<IInstagramAccountsRepository["recoverInternal"]>()
    .mockResolvedValue(undefined),
  markWebhookReceivedInternal: vi
    .fn<IInstagramAccountsRepository["markWebhookReceivedInternal"]>()
    .mockResolvedValue(undefined),
  saveHealthInternal: vi
    .fn<IInstagramAccountsRepository["saveHealthInternal"]>()
    .mockResolvedValue(undefined),
  refreshTokenInternal: vi
    .fn<IInstagramAccountsRepository["refreshTokenInternal"]>()
    .mockResolvedValue(true),
  listExpiringTokensInternal: vi
    .fn<IInstagramAccountsRepository["listExpiringTokensInternal"]>()
    .mockResolvedValue([]),
});

export const mockInstagramInboxRepository = () => ({
  saveMessage: vi
    .fn<IInstagramInboxRepository["saveMessage"]>()
    .mockResolvedValue({
      outcome: "done",
      chatId: "chat-1",
      needsProfile: false,
    }),
  saveEdit: vi
    .fn<IInstagramInboxRepository["saveEdit"]>()
    .mockResolvedValue("done"),
  saveReaction: vi
    .fn<IInstagramInboxRepository["saveReaction"]>()
    .mockResolvedValue("done"),
  saveReceipt: vi
    .fn<IInstagramInboxRepository["saveReceipt"]>()
    .mockResolvedValue("done"),
  saveSentMessage: vi
    .fn<IInstagramInboxRepository["saveSentMessage"]>()
    .mockResolvedValue(undefined),
  savePublicReply: vi
    .fn<IInstagramInboxRepository["savePublicReply"]>()
    .mockResolvedValue(undefined),
  saveProfile: vi
    .fn<IInstagramInboxRepository["saveProfile"]>()
    .mockResolvedValue(undefined),
  markRead: vi.fn<IInstagramInboxRepository["markRead"]>().mockResolvedValue(0),
  findMediaUrl: vi
    .fn<IInstagramInboxRepository["findMediaUrl"]>()
    .mockResolvedValue(null),
});

export const mockInstagramSendsRepository = () => ({
  findById: vi.fn<IInstagramSendsRepository["findById"]>(),
  findSent: vi
    .fn<IInstagramSendsRepository["findSent"]>()
    .mockResolvedValue(null),
  findByIdempotencyKey: vi
    .fn<IInstagramSendsRepository["findByIdempotencyKey"]>()
    .mockResolvedValue(null),
  begin: vi.fn<IInstagramSendsRepository["begin"]>(),
  complete: vi
    .fn<IInstagramSendsRepository["complete"]>()
    .mockResolvedValue(undefined),
  fail: vi.fn<IInstagramSendsRepository["fail"]>().mockResolvedValue(undefined),
});

export const mockInstagramInteractionsRepository = () => ({
  list: vi.fn<IInstagramInteractionsRepository["list"]>().mockResolvedValue([]),
  find: vi
    .fn<IInstagramInteractionsRepository["find"]>()
    .mockResolvedValue(null),
  findMany: vi
    .fn<IInstagramInteractionsRepository["findMany"]>()
    .mockResolvedValue([]),
  findReplyByKey: vi
    .fn<IInstagramInteractionsRepository["findReplyByKey"]>()
    .mockResolvedValue(null),
  startReply: vi.fn<IInstagramInteractionsRepository["startReply"]>(),
  finishReply: vi
    .fn<IInstagramInteractionsRepository["finishReply"]>()
    .mockResolvedValue(undefined),
  save: vi
    .fn<IInstagramInteractionsRepository["save"]>()
    .mockResolvedValue(true),
  findPermalinkInternal: vi
    .fn<IInstagramInteractionsRepository["findPermalinkInternal"]>()
    .mockResolvedValue(null),
  existsInternal: vi
    .fn<IInstagramInteractionsRepository["existsInternal"]>()
    .mockResolvedValue(false),
  isOurReplyInternal: vi
    .fn<IInstagramInteractionsRepository["isOurReplyInternal"]>()
    .mockResolvedValue(false),
  settleStaleRepliesInternal: vi
    .fn<IInstagramInteractionsRepository["settleStaleRepliesInternal"]>()
    .mockResolvedValue(0),
});

/** Meta, scripted. Each call answers what the spec says, or a sensible default. */
export const mockInstagramGraphApi = () => ({
  inspect: vi.fn<IInstagramGraphApi["inspect"]>().mockResolvedValue({
    username: "cuidda.demo",
    expiresAt: null,
  }),
  exchangeLogin: vi
    .fn<IInstagramGraphApi["exchangeLogin"]>()
    .mockResolvedValue("long-lived-token-0123456789"),
  listLoginAccounts: vi
    .fn<IInstagramGraphApi["listLoginAccounts"]>()
    .mockResolvedValue([
      {
        instagramId: "17841400000000001",
        username: "cuidda.demo",
        pageName: "Cuidda",
      },
    ]),
  subscribe: vi
    .fn<IInstagramGraphApi["subscribe"]>()
    .mockResolvedValue(undefined),
  unsubscribe: vi
    .fn<IInstagramGraphApi["unsubscribe"]>()
    .mockResolvedValue(undefined),
  refreshToken: vi
    .fn<IInstagramGraphApi["refreshToken"]>()
    .mockResolvedValue({ token: "new-token", expiresAt: null }),
  send: vi.fn<IInstagramGraphApi["send"]>().mockResolvedValue("mid-1"),
  react: vi.fn<IInstagramGraphApi["react"]>().mockResolvedValue(undefined),
  markSeen: vi
    .fn<IInstagramGraphApi["markSeen"]>()
    .mockResolvedValue(undefined),
  profile: vi
    .fn<IInstagramGraphApi["profile"]>()
    .mockResolvedValue({ name: "Ana", username: "ana", pictureUrl: null }),
  ownProfile: vi.fn<IInstagramGraphApi["ownProfile"]>().mockResolvedValue({
    name: null,
    username: null,
    biography: null,
    pictureUrl: null,
  }),
  download: vi.fn<IInstagramGraphApi["download"]>(),
  privateReply: vi
    .fn<IInstagramGraphApi["privateReply"]>()
    .mockResolvedValue({ mid: "mid-private", person: "998877" }),
  replyToComment: vi
    .fn<IInstagramGraphApi["replyToComment"]>()
    .mockResolvedValue("comment-2"),
  replyToMention: vi
    .fn<IInstagramGraphApi["replyToMention"]>()
    .mockResolvedValue("comment-3"),
  mention: vi.fn<IInstagramGraphApi["mention"]>().mockResolvedValue({
    text: "@cuidda.demo olha isso",
    username: "joao",
    permalink: "https://www.instagram.com/p/xyz/",
    occurredAt: new Date("2026-12-01T10:00:00.000Z"),
  }),
  comment: vi.fn<IInstagramGraphApi["comment"]>().mockResolvedValue({
    text: "Quanto custa?",
    username: "ana",
    authorId: "555",
    mediaId: "post-1",
    productType: "FEED",
    parentId: null,
  }),
  permalink: vi
    .fn<IInstagramGraphApi["permalink"]>()
    .mockResolvedValue("https://www.instagram.com/p/abc/"),
  media: vi.fn<IInstagramGraphApi["media"]>().mockResolvedValue({
    mediaType: "IMAGE",
    mediaUrl: "https://scontent.cdninstagram.com/p.jpg",
    thumbnailUrl: null,
  }),
  mentionedMedia: vi.fn<IInstagramGraphApi["mentionedMedia"]>(),
});
