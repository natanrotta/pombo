import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type {
  IInstagramGraphApi,
  InstagramAccess,
  InstagramOutgoing,
  InstagramSendable,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type {
  ClaimedInstagramMessage,
  IInstagramOutboxRepository,
  InstagramSendError,
} from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { INSTAGRAM_MEDIA_URL_SECONDS } from "@modules/instagram/domain/value-object/instagram-media";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

/** Longer than a call to Meta can take. Once it ends, nobody is sending it. */
const LEASE_MS = 60_000;
/** Then the chat goes to the end of the line. */
const TIME_SLICE_MS = 10_000;
const MAX_RETRY_MS = 10 * 60 * 1000;

/** What leaves: a message as Meta takes it, or a reaction. */
type Ready =
  | { kind: "message"; message: InstagramSendable; replyToMid: string | null }
  | Extract<InstagramOutgoing, { kind: "reaction" }>;

const ours = (reason: InstagramSendError["reason"]): InstagramSendError => ({
  code: null,
  reason,
  details: null,
});

/**
 * Sends what waits in a chat, one at a time and in order. Meta has no
 * idempotency key, so a message is only sent again when it certainly did not
 * arrive. With any doubt it stays UNCERTAIN, and its echo settles it.
 */
@injectable()
export class SendInstagramOutboxUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramOutboxRepository)
    private readonly outbox: IInstagramOutboxRepository,
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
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

  private async send(
    message: ClaimedInstagramMessage,
    now: Date,
  ): Promise<void> {
    let credentials;
    let content;
    try {
      credentials = await this.accounts.findCredentialsInternal(
        message.deviceId,
      );
      content = message.outgoing && (await this.contentOf(message));
    } catch (error) {
      // Nothing was sent, so its outcome must not look unknown.
      await this.outbox.reschedule(message.id, retryTime(message.attempts));
      throw error;
    }
    if (!credentials) return; // deleted just now, and the message with it
    const refusal = this.check(message, now);
    if (refusal || !content) {
      await this.outbox.fail(message, refusal ?? ours("unreadable"), now);
      return;
    }

    let mid;
    try {
      mid = await this.instagram.call(credentials, (access) =>
        this.deliver(access, message.to, content),
      );
    } catch (error) {
      await this.settle(message, error, now);
      return;
    }
    // Outside of the try: Meta has it, so a failure to save that must not look
    // like a failure to send. Its lease ends, and its echo settles it.
    await this.outbox.complete(message, mid);
  }

  /** Meta's id of the message; null for a reaction, which has none. */
  private async deliver(
    access: InstagramAccess,
    to: string,
    content: Ready,
  ): Promise<string | null> {
    if (content.kind === "reaction") {
      await this.graph.react(access, to, content.mid, content.react);
      return null;
    }
    return this.graph.send(access, to, content.message, content.replyToMid);
  }

  /** Null when what was stored cannot be sent. */
  private async contentOf({
    outgoing,
  }: ClaimedInstagramMessage): Promise<Ready | null> {
    if (!outgoing) return null;
    if (outgoing.kind === "reaction") return outgoing;
    const { replyToMid = null, ...rest } = outgoing;
    if (rest.kind !== "file") {
      return { kind: "message", message: rest, replyToMid };
    }
    const { source } = rest;
    const url =
      "url" in source
        ? source.url
        : // A link that only lasts while Meta fetches it.
          await this.storage.getSignedUrl(
            source.storageKey,
            INSTAGRAM_MEDIA_URL_SECONDS,
          );
    return {
      kind: "message",
      message: { kind: "file", type: rest.type, url },
      replyToMid,
    };
  }

  /** It may have waited for long since it was accepted. */
  private check(
    message: ClaimedInstagramMessage,
    now: Date,
  ): InstagramSendError | null {
    if (!hasWindow(message.windowClosesAt, now)) {
      return ours("reply_window_closed");
    }
    return message.expiresAt <= now ? ours("expired") : null;
  }

  private async settle(
    message: ClaimedInstagramMessage,
    error: unknown,
    askedAt: Date,
  ): Promise<void> {
    if (error instanceof InstagramApiError && !error.mayHaveArrived) {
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
    if (error instanceof InstagramUnreachableError && !error.mayHaveArrived) {
      await this.outbox.reschedule(message.id, retryTime(message.attempts));
      return;
    }
    await this.outbox.markUncertain(message.id, message.deviceId);
    // Not from Meta: the job reports it. The message is already settled.
    const isMeta =
      error instanceof InstagramApiError ||
      error instanceof InstagramUnreachableError;
    if (!isMeta) throw error;
  }
}

/** 4, 16, 64 seconds… with a little more, so the ones that failed together do
 *  not come back together. */
function retryTime(attempts: number): Date {
  const wait = Math.min(1000 * 4 ** attempts, MAX_RETRY_MS);
  return new Date(Date.now() + wait * (1 + Math.random() / 4));
}
