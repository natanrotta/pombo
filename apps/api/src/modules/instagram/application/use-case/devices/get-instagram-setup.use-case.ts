import { inject, injectable } from "tsyringe";
import type { InstagramSetupDTO } from "@pingo/shared-types";
import { INSTAGRAM_LOGIN_SCOPES } from "@modules/instagram/domain/value-object/instagram-webhook";
import { DI_TOKENS } from "@core/container/tokens";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";
import type { AppConfig } from "@shared/provider/app-config.interface";

/** What to paste in Meta's console. */
@injectable()
export class GetInstagramSetupUseCase {
  constructor(
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  execute(): InstagramSetupDTO {
    const {
      INSTAGRAM_ENABLED: enabled,
      API_PUBLIC_URL,
      META_APP_ID,
      META_INSTAGRAM_SIGNUP_CONFIG_ID: configId,
      META_GRAPH_API_VERSION: graphVersion,
      INSTAGRAM_APP_ID,
      INSTAGRAM_APP_SECRET,
    } = this.config;
    return {
      enabled,
      callbackUrl: `${API_PUBLIC_URL.replace(/\/$/, "")}/api/webhooks/instagram`,
      verifyToken: (enabled && this.config.META_WEBHOOK_VERIFY_TOKEN) || "",
      fields: INSTAGRAM_WEBHOOK_FIELDS,
      login:
        enabled && META_APP_ID && configId
          ? { appId: META_APP_ID, configId, graphVersion }
          : null,
      instagramLogin:
        enabled && INSTAGRAM_APP_ID && INSTAGRAM_APP_SECRET
          ? { appId: INSTAGRAM_APP_ID, scopes: INSTAGRAM_LOGIN_SCOPES }
          : null,
    };
  }
}
