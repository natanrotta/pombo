import { httpClient } from "@/core/http/httpClient";
import type { TemplateRepository } from "@/modules/templates/domain/repositories/TemplateRepository";
import type {
  AccountTemplateCatalog,
  TemplateCatalog,
  TemplateSync,
} from "@/modules/templates/domain/entities/Template";
import type { SyncAccountTemplatesRequestDTO } from "@pingo/shared-types";

export class HttpTemplateRepository implements TemplateRepository {
  list(deviceId: string, signal?: AbortSignal): Promise<TemplateCatalog> {
    return httpClient.get<never, TemplateCatalog>(
      `/official/devices/${deviceId}/templates`,
      { signal },
    );
  }

  listForAccount(
    deviceId: string | null,
    signal?: AbortSignal,
  ): Promise<AccountTemplateCatalog> {
    return httpClient.get<never, AccountTemplateCatalog>(
      "/official/templates",
      { params: deviceId ? { deviceId } : undefined, signal },
    );
  }

  syncAccount(deviceId: string | null): Promise<TemplateSync | null> {
    const body: SyncAccountTemplatesRequestDTO = deviceId ? { deviceId } : {};
    return httpClient.post<never, TemplateSync | null>(
      "/official/templates/sync",
      body,
    );
  }
}
