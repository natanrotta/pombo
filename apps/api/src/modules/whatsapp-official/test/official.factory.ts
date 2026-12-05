import type { TemplateSyncDTO } from "@pingo/shared-types";
import {
  MessageTemplate,
  type MessageTemplateProps,
} from "@modules/whatsapp-official/domain/entity/message-template.entity";
import type { OfficialCredentials } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { OfficialMessage } from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";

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
  status: "DONE",
  savedTemplates: 0,
  errorReason: null,
  startedAt: FIXED.toISOString(),
  finishedAt: FIXED.toISOString(),
  ...overrides,
});
