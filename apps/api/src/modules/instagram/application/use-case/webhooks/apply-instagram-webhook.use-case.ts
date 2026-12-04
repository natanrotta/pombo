import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  IInstagramAccountsRepository,
  InstagramTarget,
} from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import type { InstagramWebhookItem } from "@modules/instagram/domain/value-object/instagram-webhook";
import { AppError, isTransientError } from "@shared/error";
import type { IErrorReporter } from "@shared/provider/error-reporter.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { RetryLater } from "@shared/util/retry-later";

/** `unknown`: it is about a message, or the result of a send, that is not
 *  saved yet, and may be in a moment. */
type Outcome = "done" | "unknown";
type Item<K extends InstagramWebhookItem["kind"]> = Extract<
  InstagramWebhookItem,
  { kind: K }
>;

/** The device of an account of Meta's; null when it is not one of Pingo's. */
type FindTarget = (instagramId: string) => Promise<InstagramTarget | null>;

/** How long Meta is asked for something while it waits for the answer to its
 *  own webhook. */
const GRAPH_TIMEOUT_MS = 5_000;

/** The kinds that may ask Meta for what the webhook did not bring. */
const asksMeta = (item: InstagramWebhookItem): boolean =>
  item.kind === "comment" || item.kind === "mention";

/**
 * Applies what a webhook of Meta's about Instagram says, while Meta waits for
 * its answer. Each item is on its own, and one that fails does not stop the
 * others; the ones that may ask Meta for something go last, so Meta being
 * slow delays nothing else. Only a failure that may pass (`isTransientError`:
 * the database or Meta not answering now) is raised at the end, the first
 * one, so Meta sends everything again. One that would fail the same way every
 * time is logged, reported and skipped: Meta sending it again for days would
 * fix nothing, and could end with Meta turning the app's webhooks off, for
 * every account. Repeating an item changes nothing, in any order.
 */
@injectable()
export class ApplyInstagramWebhookUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.RetryLater)
    private readonly retries: RetryLater,
    @inject(DI_TOKENS.ErrorReporter)
    private readonly reporter: IErrorReporter,
  ) {}

  async execute(items: InstagramWebhookItem[]): Promise<void> {
    const find = this.oncePerBatch();
    let transient: { error: unknown } | null = null;
    const ordered = [
      ...items.filter((item) => !asksMeta(item)),
      ...items.filter(asksMeta),
    ];
    for (const item of ordered) {
      try {
        if ((await this.apply(item, find)) === "unknown") this.applyLater(item);
      } catch (error) {
        if (isTransientError(error)) transient ??= { error };
        else await this.skip(item, error, find);
      }
    }
    if (transient) throw transient.error;
  }

  /**
   * Each account of the batch is looked up once, and its device is marked as
   * reached by Meta once: a batch has many items of one account, and marking
   * is a write on the same row for each.
   */
  private oncePerBatch(): FindTarget {
    const found = new Map<string, Promise<InstagramTarget | null>>();
    return (instagramId) => {
      let target = found.get(instagramId);
      if (!target) {
        target = this.accounts
          .findByInstagramIdInternal(instagramId)
          .then(async (device) => {
            if (device) {
              await this.accounts.markWebhookReceivedInternal(
                device.deviceId,
                new Date(),
              );
            }
            return device;
          });
        found.set(instagramId, target);
      }
      return target;
    };
  }

  /** Without what the item says: its kind, what failed and whose it is. */
  private async skip(
    item: InstagramWebhookItem,
    error: unknown,
    find: FindTarget,
  ): Promise<void> {
    const target =
      "accountId" in item ? await find(item.accountId).catch(() => null) : null;
    const context = {
      kind: item.kind,
      // The class: the errors of the app do not set a `name`.
      error: error instanceof Error ? error.constructor.name : "unknown",
      code: error instanceof AppError ? error.code : null,
      deviceId: target?.deviceId ?? null,
    };
    this.logger.error(
      context,
      "an item of an Instagram webhook can never be applied, and was skipped",
    );
    this.reporter.report(
      error,
      context,
      error instanceof AppError && error.statusCode < 500,
    );
  }

  /**
   * Meta is not made to wait, nor to send it again: the item alone is tried a
   * few more times, in memory. Most of them never come, so it is then given
   * up without a word, and a restart loses it. One that already waits is not
   * scheduled again when Meta delivers it again.
   */
  private applyLater(item: InstagramWebhookItem): void {
    this.retries.schedule(async () => {
      try {
        const find: FindTarget = (instagramId) =>
          this.accounts.findByInstagramIdInternal(instagramId);
        return (await this.apply(item, find)) !== "unknown";
      } catch (error) {
        this.logger.warn(
          {
            kind: item.kind,
            error: error instanceof Error ? error.name : "unknown",
          },
          "an item of an Instagram webhook could not be applied again",
        );
        return false;
      }
    }, retryKey(item));
  }

  private async apply(
    item: InstagramWebhookItem,
    find: FindTarget,
  ): Promise<Outcome> {
    if (item.kind === "invalid") {
      // Meta sending it again would not fix it: the reader needs a fix.
      this.logger.error(
        { field: item.field },
        "an item of an Instagram webhook cannot be read",
      );
      return "done";
    }
    const target = await find(item.accountId);
    // Not an account of Pingo's.
    if (!target) return "done";
    switch (item.kind) {
      case "message":
        return this.saveMessage(target, item);
      case "edit":
        return this.inbox.saveEdit(target, item);
      case "reaction":
        return this.inbox.saveReaction(target, item);
      case "comment":
        return this.saveComment(target, item);
      case "mention":
        return this.saveMention(target, item);
      case "read":
      case "delivery":
        return this.inbox.saveReceipt(target, {
          peer: item.peer,
          status: item.kind === "read" ? "READ" : "DELIVERY_ACK",
          mids: item.mids,
          watermark: item.watermark,
        });
    }
  }

  private async saveMessage(
    target: InstagramTarget,
    { message }: Item<"message">,
  ): Promise<Outcome> {
    const { outcome, chatId, needsProfile } = await this.inbox.saveMessage(
      target,
      message,
    );
    // The message is saved, and Meta's answer about who wrote it is not
    // waited for.
    if (needsProfile) void this.saveProfile(target, chatId, message.peer);
    return outcome;
  }

  /**
   * The name and the username of who wrote, until the chat has the username:
   * without it the chat only has an id, and stays apart from the person's
   * comments and mentions. It never fails: when Meta cannot answer now, the
   * next message of the person asks again.
   */
  private async saveProfile(
    { deviceId }: InstagramTarget,
    chatId: string,
    person: string,
  ): Promise<void> {
    try {
      const credentials = await this.accounts.findCredentialsInternal(deviceId);
      if (!credentials?.token) return;
      const { name, username } = await this.graph.profile(
        {
          instagramId: credentials.instagramId,
          token: credentials.token,
        },
        person,
      );
      // The photo is copied apart, by the avatar queue: its URL expires.
      await this.inbox.saveProfile(deviceId, chatId, { name, username });
    } catch (error) {
      this.logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "could not read the profile of an Instagram user",
      );
    }
  }

  private async saveComment(
    target: InstagramTarget,
    received: Item<"comment">,
  ): Promise<Outcome> {
    const { deviceId } = target;
    const item = received.isPartial
      ? await this.completeComment(target, received)
      : received;
    // Meta also tells about the comments of the account itself, such as the
    // answers that Pingo posts: nobody must answer them again. The others go
    // to the chat of their author, by username.
    const isOurs =
      item.author.id === target.instagramId ||
      (item.author.username !== null &&
        item.author.username === target.username) ||
      (await this.interactions.isOurReplyInternal(deviceId, item.commentId));
    const permalink =
      item.mediaId === null || item.isLive || isOurs
        ? null
        : await this.permalinkOf(target, item.mediaId);
    await this.interactions.save(target, {
      kind: item.isLive ? "LIVE_COMMENT" : "COMMENT",
      commentId: item.commentId,
      mediaId: item.mediaId,
      parentId: item.parentId,
      authorId: item.author.id,
      username: item.author.username,
      text: item.text,
      permalink,
      productType: item.productType,
      isOurs,
      occurredAt: item.occurredAt,
    });
    return "done";
  }

  /**
   * The older shape of the webhook only has the comment's id and text: who
   * wrote it and on which post are asked of Meta, so it goes to the chat of
   * its author like any other. Through `InstagramApiService`, so a bad token
   * marks the device. A refusal that asking again would repeat (the comment
   * deleted or not found, the token, a permission) keeps what came: the
   * comment is saved as it is. What may pass (a limit, Meta down or slow) is
   * raised, and Meta sends the whole webhook again: saved without its author,
   * it would never be completed, nor known as ours.
   */
  private async completeComment(
    { deviceId }: InstagramTarget,
    item: Item<"comment">,
  ): Promise<Item<"comment">> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return item;
    try {
      const details = await this.instagram.call(credentials, (access) =>
        withinWebhook(this.graph.comment(access, item.commentId)),
      );
      return {
        ...item,
        mediaId: item.mediaId ?? details.mediaId,
        parentId: item.parentId ?? details.parentId,
        productType: item.productType ?? details.productType,
        author: {
          id: item.author.id ?? details.authorId,
          username: item.author.username ?? details.username,
        },
        text: item.text ?? details.text,
        isPartial: false,
      };
    } catch (error) {
      if (error instanceof InstagramApiError && !error.canRetry) return item;
      throw error;
    }
  }

  /** Meta's webhook only has the ids of a mention, so the rest is asked once. */
  private async saveMention(
    target: InstagramTarget,
    item: Item<"mention">,
  ): Promise<Outcome> {
    const externalId = item.commentId ?? `media:${item.mediaId}`;
    if (
      await this.interactions.existsInternal(
        target.deviceId,
        "MENTION",
        externalId,
      )
    ) {
      return "done";
    }
    const details = await this.details(target, item);
    await this.interactions.save(target, {
      kind: "MENTION",
      commentId: item.commentId,
      mediaId: item.mediaId,
      parentId: null,
      authorId: null,
      username: details?.username ?? null,
      text: details?.text ?? null,
      permalink: details?.permalink ?? null,
      productType: null,
      isOurs: false,
      occurredAt: details?.occurredAt ?? item.occurredAt,
    });
    return "done";
  }

  /** Null when Meta refuses to tell, which it does for a deleted post. An
   *  answer that does not come is tried again. */
  private async details(
    { deviceId }: InstagramTarget,
    { mediaId, commentId }: Item<"mention">,
  ) {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials?.token) return null;
    try {
      return await withinWebhook(
        this.graph.mention(
          {
            instagramId: credentials.instagramId,
            token: credentials.token,
          },
          mediaId,
          commentId,
        ),
      );
    } catch (error) {
      if (error instanceof InstagramApiError) return null;
      throw error;
    }
  }

  /** The link of the post, from an earlier comment or from Meta. Without it the
   *  comment is still saved. */
  private async permalinkOf(
    { deviceId }: InstagramTarget,
    mediaId: string,
  ): Promise<string | null> {
    const known = await this.interactions.findPermalinkInternal(
      deviceId,
      mediaId,
    );
    if (known) return known;
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials?.token) return null;
    return withinWebhook(
      this.graph.permalink(
        {
          instagramId: credentials.instagramId,
          token: credentials.token,
        },
        mediaId,
      ),
    ).catch(() => null);
  }
}

/**
 * Meta's answer, or giving up on it after `GRAPH_TIMEOUT_MS`, as Meta not
 * answering: its own webhook waits meanwhile, and gives up too. The call
 * itself still ends by the timeout of who makes it.
 */
function withinWebhook<T>(call: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new InstagramUnreachableError(true)),
      GRAPH_TIMEOUT_MS,
    );
  });
  // Nobody waits for it once the time is up.
  call.catch(() => undefined);
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}

/** What makes two deliveries the same item that waits; only the kinds that
 *  may wait have one. */
function retryKey(item: InstagramWebhookItem): string | undefined {
  switch (item.kind) {
    case "message":
      return `message:${item.accountId}:${item.message.mid}:${item.message.isDeleted}`;
    case "edit":
      return `edit:${item.accountId}:${item.mid}:${item.occurredAt.getTime()}`;
    case "reaction":
      return `reaction:${item.accountId}:${item.peer}:${item.mid}:${item.emoji}`;
    default:
      return undefined;
  }
}
