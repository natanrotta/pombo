import type { AuthRepository } from "@/modules/auth/domain/repositories/AuthRepository";
import type { DeviceRepository } from "@/modules/devices/domain/repositories/DeviceRepository";
import type { AccountRepository } from "@/modules/account/domain/repositories/AccountRepository";
import type { ConversationRepository } from "@/modules/conversations/domain/repositories/ConversationRepository";
import type { OfficialRepository } from "@/modules/official/domain/repositories/OfficialRepository";
import type { TemplateRepository } from "@/modules/templates/domain/repositories/TemplateRepository";
import type { MessagingRepository } from "@/modules/messaging/domain/repositories/MessagingRepository";
import type { InstagramRepository } from "@/modules/instagram/domain/repositories/InstagramRepository";

import { HttpAuthRepository } from "@/modules/auth/infrastructure/repositories/HttpAuthRepository";
import { HttpDeviceRepository } from "@/modules/devices/infrastructure/repositories/HttpDeviceRepository";
import { HttpAccountRepository } from "@/modules/account/infrastructure/repositories/HttpAccountRepository";
import { HttpConversationRepository } from "@/modules/conversations/infrastructure/repositories/HttpConversationRepository";
import { HttpOfficialRepository } from "@/modules/official/infrastructure/repositories/HttpOfficialRepository";
import { HttpTemplateRepository } from "@/modules/templates/infrastructure/repositories/HttpTemplateRepository";
import { HttpMessagingRepository } from "@/modules/messaging/infrastructure/repositories/HttpMessagingRepository";
import { HttpInstagramRepository } from "@/modules/instagram/infrastructure/repositories/HttpInstagramRepository";

export const repositories = {
  auth: new HttpAuthRepository() as AuthRepository,
  devices: new HttpDeviceRepository() as DeviceRepository,
  account: new HttpAccountRepository() as AccountRepository,
  conversations: new HttpConversationRepository() as ConversationRepository,
  official: new HttpOfficialRepository() as OfficialRepository,
  templates: new HttpTemplateRepository() as TemplateRepository,
  messaging: new HttpMessagingRepository() as MessagingRepository,
  instagram: new HttpInstagramRepository() as InstagramRepository,
} as const;
