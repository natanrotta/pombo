import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type {
  IMetaCloudApi,
  MetaRecipient,
} from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { StoredMetaError } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type {
  ClaimedMessage,
  IOfficialOutboxRepository,
} from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { hasWindow } from "@modules/whatsapp-official/domain/value-object/service-window";

/** Longer than a call to Meta can take. Once it ends, nobody is sending it. */
const LEASE_MS = 60_000;
/** Then the chat goes to the end of the line. */
const TIME_SLICE_MS = 10_000;
const MAX_RETRY_MS = 10 * 60 * 1000;

const ours = (reason: StoredMetaError["reason"]): StoredMetaError => ({
  code: null,
  reason,
  details: null,
});

/**
 * Sends what waits in a chat, one at a time and in order. Meta has no
 * idempotency key, so a message is only sent again when it certainly did not
 * arrive. With any doubt it stays UNCERTAIN, and a later status settles it.
 */
@injectable()
export class SendOutboxUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialOutboxRepository)
    private readonly outbox: IOfficialOutboxRepository,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
  ) {}

  /** When the chat has to be looked at again; null when nothing waits. */
  async execute(chatId: string): Promise<Date | null> {
    const deadline = Date.now() + TIME_SLICE_MS;
    while (Date.now() < deadline) {
      const now = new Date();
      const message = await this.outbox.claimNext(
        chatId,
        now,
        new Date(now.getTime() + LEASE_MS),
      );
      if (!message) break;
      await this.send(message, now);
    }
    return this.outbox.nextAttemptAt(chatId);
  }

  private async send(message: ClaimedMessage, now: Date): Promise<void> {
    const credentials = await this.accounts
      .findCredentialsInternal(message.deviceId)
      .catch(async (error: unknown) => {
        // Nothing was sent, so its outcome must not look unknown.
        await this.outbox.reschedule(message.id, retryTime(message.attempts));
        throw error;
      });
    if (!credentials) return; // deleted just now, and the message with it
    const { outgoing } = message;
    const to = recipientOf(message);
    const refusal = this.check(message, now);
    if (refusal || !outgoing || !to) {
      await this.outbox.fail(message, refusal ?? ours("unreadable"), now);
      return;
    }

    let sent;
    try {
      sent = await this.official.call(credentials, (token) =>
        this.meta.send(
          token,
          credentials.phoneNumberId,
          to,
          outgoing,
          message.id,
        ),
      );
    } catch (error) {
      await this.settle(message, error, now);
      return;
    }
    // Outside of the try: Meta has it, so a failure to save that must not look
    // like a failure to send. Its lease ends, and the status settles it.
    await this.outbox.complete(message, sent);
  }

  /** It may have waited for long since it was accepted. */
  private check(message: ClaimedMessage, now: Date): StoredMetaError | null {
    const isTemplate = message.outgoing?.type === "template";
    if (!isTemplate && !hasWindow(message.windowClosesAt, now)) {
      return message.outgoing ? ours("window_closed") : ours("unreadable");
    }
    return message.expiresAt <= now ? ours("expired") : null;
  }

  private async settle(
    message: ClaimedMessage,
    error: unknown,
    askedAt: Date,
  ): Promise<void> {
    if (error instanceof MetaApiError && !error.mayHaveArrived) {
      const retryAt = retryTime(message.attempts);
      // Waiting longer than it can wait would hide the real reason.
      if (error.canRetry && retryAt < message.expiresAt) {
        await this.outbox.reschedule(message.id, retryAt);
        return;
      }
      await this.outbox.fail(
        message,
        {
          code: error.metaCode,
          reason: error.reason,
          details: error.metaDetails,
        },
        askedAt,
      );
      return;
    }
    if (error instanceof MetaUnreachableError && !error.mayHaveArrived) {
      await this.outbox.reschedule(message.id, retryTime(message.attempts));
      return;
    }
    await this.outbox.markUncertain(message.id, message.deviceId);
    // Not from Meta: the job reports it. The message is already settled.
    const isMeta =
      error instanceof MetaApiError || error instanceof MetaUnreachableError;
    if (!isMeta) throw error;
  }
}

/** A BSUID only when there is no phone: some messages need one. */
function recipientOf({ to }: ClaimedMessage): MetaRecipient | null {
  if (to.phone !== null) return { phone: to.phone };
  return to.bsuid === null ? null : { bsuid: to.bsuid };
}

/** What Meta asks for: 4, 16, 64 seconds… with a little more, so the ones that
 *  failed together do not come back together. */
function retryTime(attempts: number): Date {
  const wait = Math.min(1000 * 4 ** attempts, MAX_RETRY_MS);
  return new Date(Date.now() + wait * (1 + Math.random() / 4));
}
