import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { readWebhook } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { parseJson } from "@shared/util/parse-json";
import { ApplyWebhookUseCase } from "./apply-webhook.use-case";

/** In constant time. Both sides become a hash first, so not even their length
 *  can be measured. */
function isSame(a: string, b: string): boolean {
  const hash = (value: string): Buffer =>
    createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/**
 * The door for Meta. It checks who is calling and applies what the body says
 * before it answers: without a 200, Meta sends everything again for days.
 */
@injectable()
export class ReceiveWebhookUseCase {
  constructor(
    @inject(ApplyWebhookUseCase)
    private readonly apply: ApplyWebhookUseCase,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** Meta does this once, when the URL is set. */
  verify(mode: unknown, token: unknown): boolean {
    const expected = this.config.META_WEBHOOK_VERIFY_TOKEN;
    return (
      mode === "subscribe" &&
      typeof token === "string" &&
      expected !== undefined &&
      isSame(token, expected)
    );
  }

  /** `body` is exactly what arrived: that is what Meta signed. */
  async execute(body: Buffer, signature: string | undefined): Promise<void> {
    const secret = this.config.META_APP_SECRET;
    const expected =
      secret &&
      `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    if (!expected || !signature || !isSame(signature, expected)) {
      throw new UnauthorizedError("Invalid signature");
    }

    const items = readWebhook(parseJson(body.toString("utf8")));
    if (!items) {
      // Meta sending it again would not fix it, so it gets its 200.
      this.logger.error({}, "a webhook of Meta's cannot be read");
      return;
    }
    await this.apply.execute(items);
  }
}
