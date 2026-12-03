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
import {
  type InstagramWebhookItem,
  readInstagramWebhook,
} from "@modules/instagram/domain/value-object/instagram-webhook";
import { PermanentError } from "@shared/error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** How long something that Pingo does not know yet is waited for: an account
 *  being registered, a message that an edit or a reaction is about, or the
 *  result of a send that its echo is about. Most of them never come, so it is
 *  short. */
const UNKNOWN_WAIT_MS = 2 * 60 * 1000;
/** How long the profile of a person is asked again, when Meta could not
 *  answer (a limit, an outage): without its username, the chat of their
 *  direct messages stays apart from their comments and mentions. */
const PROFILE_WAIT_MS = 30 * 60 * 1000;

/** `profile`: done, but the person's profile is to be asked again. */
type Outcome = "done" | "unknown" | "invalid" | "profile";
type Item<K extends InstagramWebhookItem["kind"]> = Extract<
  InstagramWebhookItem,
  { kind: K }
>;

/**
 * Applies a webhook of Meta's about Instagram. Each item is on its own: one that
 * fails does not stop the others, and repeating one changes nothing, in any
 * order. So a failure just runs the whole event again.
 */
@injectable()
export class ProcessInstagramWebhookUseCase {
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
  ) {}

  async execute(eventId: string): Promise<void> {
    const event = await this.inbox.findPendingEvent(eventId);
    if (!event) return; // already done, by another job
    const items = this.read(event.payload);

    const outcomes = new Set<Outcome>();
    const errors: unknown[] = [];
    for (const item of items) {
      try {
        outcomes.add(await this.apply(item));
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw errors[0];
    const now = new Date();
    const waited = now.getTime() - event.receivedAt.getTime();
    // The sweep brings it back, until the wait is over.
    if (outcomes.has("unknown") && waited < UNKNOWN_WAIT_MS) return;
    if (outcomes.has("profile") && waited < PROFILE_WAIT_MS) return;
    // Everything else is done. This needs a fix, and then a redrive.
    if (outcomes.has("invalid")) {
      throw new PermanentError("A webhook has items that cannot be read");
    }
    await this.inbox.completeEvent(eventId, now);
  }

  private read(payload: string): InstagramWebhookItem[] {
    let body: unknown;
    try {
      body = JSON.parse(payload);
    } catch {
      throw new PermanentError("The webhook is not JSON");
    }
    const items = readInstagramWebhook(body);
    if (!items) throw new PermanentError("The webhook cannot be read");
    return items;
  }

  private async apply(item: InstagramWebhookItem): Promise<Outcome> {
    if (item.kind === "invalid") {
      this.logger.error(
        { field: item.field },
        "an item of an Instagram webhook cannot be read",
      );
      return "invalid";
    }
    const target = await this.accounts.findByInstagramIdInternal(
      item.accountId,
    );
    if (!target) return "unknown";
    await this.accounts.markWebhookReceivedInternal(
      target.deviceId,
      new Date(),
    );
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
    if (!needsProfile) return outcome;
    const saved = await this.saveProfile(target, chatId, message.peer);
    return outcome === "done" && !saved ? "profile" : outcome;
  }

  /**
   * The name and the username of who wrote, until the chat has the username:
   * without it the chat only has an id, and stays apart from the person's
   * comments and mentions. False when Meta could not answer now: the event
   * stays pending and the sweep runs it again (each new message also asks).
   * A refusal of Meta's (that person, a permission) is final for this event.
   */
  private async saveProfile(
    { deviceId }: InstagramTarget,
    chatId: string,
    person: string,
  ): Promise<boolean> {
    try {
      const credentials = await this.accounts.findCredentialsInternal(deviceId);
      if (!credentials?.token) return true;
      const { name, username } = await this.graph.profile(
        {
          instagramId: credentials.instagramId,
          api: credentials.api,
          token: credentials.token,
        },
        person,
      );
      // The photo is copied apart, by the avatar queue: its URL expires.
      await this.inbox.saveProfile(deviceId, chatId, { name, username });
      return true;
    } catch (error) {
      // The message is saved either way.
      this.logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "could not read the profile of an Instagram user",
      );
      return error instanceof InstagramApiError && !error.canRetry;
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
   * and the whole event is tried again: saved without its author, it would
   * never be completed, nor known as ours.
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
          api: credentials.api,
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
          api: credentials.api,
          token: credentials.token,
        },
        mediaId,
      )
      .catch(() => null);
  }
}
