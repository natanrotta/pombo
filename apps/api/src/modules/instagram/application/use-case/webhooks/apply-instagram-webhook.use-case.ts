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
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import type { InstagramWebhookItem } from "@modules/instagram/domain/value-object/instagram-webhook";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { RetryLater } from "@shared/util/retry-later";

/** `unknown`: it is about a message, or the result of a send, that is not
 *  saved yet, and may be in a moment. */
type Outcome = "done" | "unknown";
type Item<K extends InstagramWebhookItem["kind"]> = Extract<
  InstagramWebhookItem,
  { kind: K }
>;

/**
 * Applies what a webhook of Meta's about Instagram says, while Meta waits for
 * its answer. Each item is on its own: one that fails does not stop the
 * others, and the first failure is raised at the end, so Meta sends everything
 * again. Repeating an item changes nothing, in any order.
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
  ) {}

  async execute(items: InstagramWebhookItem[]): Promise<void> {
    const errors: unknown[] = [];
    for (const item of items) {
      try {
        if ((await this.apply(item)) === "unknown") this.applyLater(item);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
  }

  /**
   * Meta is not made to wait, nor to send it again: the item alone is tried a
   * few more times, in memory. Most of them never come, so it is then given
   * up without a word, and a restart loses it.
   */
  private applyLater(item: InstagramWebhookItem): void {
    this.retries.schedule(async (isLast) => {
      try {
        return (await this.apply(item, isLast)) !== "unknown";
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
    });
  }

  /** `isLast`: nothing tries it again, so what it waits for is not coming. */
  private async apply(
    item: InstagramWebhookItem,
    isLast = false,
  ): Promise<Outcome> {
    if (item.kind === "invalid") {
      // Meta sending it again would not fix it: the reader needs a fix.
      this.logger.error(
        { field: item.field },
        "an item of an Instagram webhook cannot be read",
      );
      return "done";
    }
    const target = await this.accounts.findByInstagramIdInternal(
      item.accountId,
    );
    // Not an account of Pingo's.
    if (!target) return "done";
    await this.accounts.markWebhookReceivedInternal(
      target.deviceId,
      new Date(),
    );
    switch (item.kind) {
      case "message":
        return this.saveMessage(target, item, isLast);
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
    isLastAttempt: boolean,
  ): Promise<Outcome> {
    const { outcome, chatId, needsProfile } = await this.inbox.saveMessage(
      target,
      message,
      { isLastAttempt },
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
   * marks the device. Only Meta refusing this comment (deleted, or not found)
   * keeps what came; anything else (a limit, Meta down, the token) is raised,
   * and Meta sends the whole webhook again: saved without its author, it
   * would never be completed, nor known as ours.
   */
  private async completeComment(
    { deviceId }: InstagramTarget,
    item: Item<"comment">,
  ): Promise<Item<"comment">> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return item;
    try {
      const details = await this.instagram.call(credentials, (access) =>
        this.graph.comment(access, item.commentId),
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
      if (
        error instanceof InstagramApiError &&
        error.reason === "invalid_request"
      ) {
        return item;
      }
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
      return await this.graph.mention(
        {
          instagramId: credentials.instagramId,
          token: credentials.token,
        },
        mediaId,
        commentId,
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
    return this.graph
      .permalink(
        {
          instagramId: credentials.instagramId,
          token: credentials.token,
        },
        mediaId,
      )
      .catch(() => null);
  }
}
