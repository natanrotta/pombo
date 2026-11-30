/**
 * Message templates of WhatsApp Official. The wire contract is declared once in
 * `@pingo/shared-types`.
 */
import type {
  MessageTemplateDTO,
  MessageTemplatesDTO,
  TemplateSyncDTO,
} from "@pingo/shared-types";

export type { TemplateVariable } from "@pingo/shared-types";

export type MessageTemplate = MessageTemplateDTO;
/** The templates and the newest import of them from Meta. */
export type TemplateCatalog = MessageTemplatesDTO;
export type TemplateSync = TemplateSyncDTO;
