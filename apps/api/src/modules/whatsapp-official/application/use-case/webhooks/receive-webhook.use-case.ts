import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import { WEBHOOK_EVENT_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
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
 * The door for Meta. It only checks who is calling and saves the body: Meta
 * wants its answer in less than 250 ms, and without a 200 it sends everything
 * again for days.
 */
@injectable()
export class ReceiveWebhookUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialInboxRepository)
    private readonly inbox: IOfficialInboxRepository,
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
    const secret = this.config.META_APP_SECRET;
    const expected =
      secret &&
      `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    if (!expected || !signature || !isSame(signature, expected)) {
      throw new UnauthorizedError("Invalid signature");
    }

    const eventId = await this.inbox.saveEvent(
      createHash("sha256").update(body).digest("hex"),
      body.toString("utf8"),
    );
    if (eventId === null) return; // the same delivery again
    // It is safe now. Redis may be down or slow, and Meta must not wait for it.
    void this.queues.announce(WEBHOOK_EVENT_QUEUE, { eventId });
  }
}
