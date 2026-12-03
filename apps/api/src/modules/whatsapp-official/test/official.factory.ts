import type { TemplateSyncDTO } from "@pingo/shared-types";
import {
  MessageTemplate,
  type MessageTemplateProps,
} from "@modules/whatsapp-official/domain/entity/message-template.entity";
import type { OfficialCredentials } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type {
  ClaimedMessage,
  OfficialMessage,
} from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";

const FIXED = new Date("2025-01-01");
let sequence = 0;

export const makeCredentials = (
  overrides: Partial<OfficialCredentials> = {},
): OfficialCredentials => ({
  deviceId: "device-1",
  officialAccountId: "official-account-1",
  wabaId: "100",
  phoneNumberId: "200",
  status: "ACTIVE",
  token: "meta-token",
  tokenExpiresAt: null,
  tokenCheckedAt: FIXED,
  ...overrides,
});

export const makeOfficialMessage = (
  overrides: Partial<OfficialMessage> = {},
): OfficialMessage => ({
  id: `official-message-${++sequence}`,
  deviceId: "device-1",
  chatId: "chat-1",
  requestHash: "hash",
  status: "PENDING",
  error: null,
  createdAt: FIXED,
  updatedAt: FIXED,
  ...overrides,
});

/** Claimed for the first time, with the window open for a day from `now`. */
export const makeClaimed = (
  overrides: Partial<ClaimedMessage> = {},
  now = new Date(),
): ClaimedMessage => {
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return {
    id: `official-message-${++sequence}`,
    accountId: "account-1",
    deviceId: "device-1",
    chatId: "chat-1",
    outgoing: { type: "text", text: { body: "oi", preview_url: true } },
    attempts: 1,
    expiresAt: tomorrow,
    windowClosesAt: tomorrow,
    to: { phone: "5511988887777", bsuid: "BR.1" },
    ...overrides,
  };
};

export const makeTemplate = (
  overrides: Partial<MessageTemplateProps> = {},
): MessageTemplate =>
  new MessageTemplate({
    id: `template-${++sequence}`,
    officialAccountId: "official-account-1",
    metaTemplateId: `meta-template-${sequence}`,
    name: "order_update",
    language: "pt_BR",
    category: "UTILITY",
    status: "APPROVED",
    quality: null,
    rejectedReason: null,
    parameterFormat: "POSITIONAL",
    components: [{ type: "BODY", text: "Oi {{1}}" }],
    updatedAt: FIXED,
    ...overrides,
  });

export const makeSync = (
  overrides: Partial<TemplateSyncDTO> = {},
): TemplateSyncDTO => ({
  status: "RUNNING",
  savedTemplates: 0,
  errorReason: null,
  startedAt: FIXED.toISOString(),
  finishedAt: null,
  ...overrides,
});
