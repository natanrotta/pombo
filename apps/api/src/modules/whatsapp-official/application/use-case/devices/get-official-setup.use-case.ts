import { inject, injectable } from "tsyringe";
import type { OfficialSetupDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { WEBHOOK_FIELDS } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import type { AppConfig } from "@shared/provider/app-config.interface";

/** What goes in Meta's console. It is the same for every account: there is one
 *  app, and the token only proves that its URL is ours. */
@injectable()
export class GetOfficialSetupUseCase {
  constructor(
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  execute(): OfficialSetupDTO {
    const {
      WHATSAPP_OFFICIAL_ENABLED: enabled,
      API_PUBLIC_URL,
      META_WEBHOOK_VERIFY_TOKEN,
      META_APP_ID,
      META_WHATSAPP_SIGNUP_CONFIG_ID: configId,
      META_GRAPH_API_VERSION: graphVersion,
      META_WHATSAPP_SIGNUP_GRANT: grant,
    } = this.config;
    return {
      enabled,
      callbackUrl: `${API_PUBLIC_URL.replace(/\/$/, "")}/api/webhooks/whatsapp-official`,
      verifyToken: (enabled && META_WEBHOOK_VERIFY_TOKEN) || "",
      fields: WEBHOOK_FIELDS,
      login:
        enabled && META_APP_ID && configId
          ? { appId: META_APP_ID, configId, graphVersion, grant }
          : null,
    };
  }
}
