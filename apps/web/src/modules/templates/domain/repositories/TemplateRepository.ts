import type {
  TemplateCatalog,
  TemplateSync,
} from "@/modules/templates/domain/entities/Template";

export interface TemplateRepository {
  list(deviceId: string, signal?: AbortSignal): Promise<TemplateCatalog>;
  /** Starts an import, or returns the one that is running. */
  sync(deviceId: string): Promise<TemplateSync>;
}
