import { httpClient } from "@/core/http/httpClient";
import type { TemplateRepository } from "@/modules/templates/domain/repositories/TemplateRepository";
import type {
  TemplateCatalog,
  TemplateSync,
} from "@/modules/templates/domain/entities/Template";

export class HttpTemplateRepository implements TemplateRepository {
  list(deviceId: string, signal?: AbortSignal): Promise<TemplateCatalog> {
    return httpClient.get<never, TemplateCatalog>(
      `/official/devices/${deviceId}/templates`,
      { signal },
    );
  }

  sync(deviceId: string): Promise<TemplateSync> {
    return httpClient.post<never, TemplateSync>(
      `/official/devices/${deviceId}/templates/sync`,
    );
  }
}
