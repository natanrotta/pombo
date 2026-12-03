import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import { INSTAGRAM_EVENT_QUEUE } from "@modules/instagram/domain/value-object/instagram-queues";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

/** In constant time. Both sides become a hash first, so not even their length
 *  can be measured. */
function isSame(a: string, b: string): boolean {
  const hash = (value: string): Buffer =>
    createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/**
 * The door for Meta, about Instagram. It only checks who is calling and saves
 * the body: Meta wants a quick answer, and without a 200 it sends everything
 * again for 36 hours.
 */
@injectable()
export class ReceiveInstagramWebhookUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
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
    // The Meta app's secret, or the Instagram app's one for the accounts of
    // Instagram's own login.
    const secrets = [
      this.config.META_APP_SECRET,
      this.config.INSTAGRAM_APP_SECRET,
    ].filter((secret): secret is string => Boolean(secret));
    const isSigned =
      signature !== undefined &&
      secrets
        .map(
          (secret) =>
            `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
        )
        // Every secret is compared, so the time says nothing of which one.
        .reduce(
          (found, expected) => isSame(signature, expected) || found,
          false,
        );
    if (!isSigned) {
      throw new UnauthorizedError("Invalid signature");
    }
    const eventId = await this.inbox.saveEvent(
      createHash("sha256").update(body).digest("hex"),
      body.toString("utf8"),
    );
    if (eventId === null) return; // the same delivery again
    // It is safe now. Redis may be down or slow, and Meta must not wait for it.
    void this.queues.announce(INSTAGRAM_EVENT_QUEUE, { eventId });
  }
}
