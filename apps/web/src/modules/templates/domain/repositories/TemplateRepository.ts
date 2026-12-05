import type {
  AccountTemplateCatalog,
  TemplateCatalog,
  TemplateSync,
} from "@/modules/templates/domain/entities/Template";

export interface TemplateRepository {
  list(deviceId: string, signal?: AbortSignal): Promise<TemplateCatalog>;
  /** Of every official device, or of the WABA of one. */
  listForAccount(
    deviceId: string | null,
    signal?: AbortSignal,
  ): Promise<AccountTemplateCatalog>;
  /** Imports the templates of the WABA of one device, or of every one, and
   *  answers how it ended. Null without an official device. */
  syncAccount(deviceId: string | null): Promise<TemplateSync | null>;
}
