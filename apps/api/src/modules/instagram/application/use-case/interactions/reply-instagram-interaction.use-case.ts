import { inject, injectable } from "tsyringe";
import type {
  InstagramInteractionDTO,
  MessageSource,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { ReplyInstagramInteractionDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type {
  InstagramInteraction,
  InstagramReplyProps,
} from "@modules/instagram/domain/entity/instagram-interaction.entity";
import type {
  IInstagramGraphApi,
  InstagramAccess,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { InstagramCredentials } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type {
  IInstagramInteractionsRepository,
  SentReply,
} from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import {
  InstagramApiError,
  InstagramReplyRefusedError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

/** The key is part of a database index, which limits its size. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

export interface ReplyInstagramInteractionInput {
  accountId: string;
  deviceId: string;
  interactionId: string;
  reply: ReplyInstagramInteractionDTO;
  idempotencyKey: string;
  source: MessageSource;
  /** Who answers from the dashboard. */
  userId?: string | undefined;
  /** A token limited to some recipients neither posts in public nor writes to
   *  who commented: neither is one of its recipients. */
  allowedRecipients?: string[] | undefined;
}

/**
 * Answers a comment or a mention, in the post or, once, in private. The answer
 * is a message of the chat of what it answers, saved as PENDING before Meta is
 * asked. Meta has no idempotency key, so nothing is tried twice: any outcome
 * but Meta taking it is FAILED, and a request that dies in between leaves it
 * PENDING, which the next boot fails as interrupted.
 */
@injectable()
export class ReplyInstagramInteractionUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
  ) {}

  async execute(
    input: ReplyInstagramInteractionInput,
  ): Promise<InstagramInteractionDTO> {
    const { accountId, deviceId, interactionId, reply, idempotencyKey } = input;
    const credentials = await this.instagram.credentials(accountId, deviceId);
    if ((input.allowedRecipients ?? []).length > 0) {
      throw new ForbiddenError(
        "This token may not answer comments",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    if (
      idempotencyKey.length === 0 ||
      idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
    ) {
      throw new BadRequestError(
        `The idempotency key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
      );
    }
    const interaction = await this.find(deviceId, interactionId);
    const requestHash = this.cipher.fingerprint(
      JSON.stringify([interactionId, reply.kind, reply.text]),
    );

    // Before the rules: a replay must succeed even when it could not be
    // answered any more, as it already was.
    const previous = await this.interactions.findReplyByKey(
      deviceId,
      idempotencyKey,
    );
    if (previous) {
      return this.replay(previous, { deviceId, interactionId, requestHash });
    }

    const now = new Date();
    const isAllowed =
      reply.kind === "PUBLIC"
        ? interaction.canReplyInPublic
        : interaction.canReplyInPrivate(now);
    if (!isAllowed) throw unavailable();
    const begun = await this.interactions.startReply(credentials, {
      deviceId,
      interactionId,
      kind: reply.kind,
      idempotencyKey,
      requestHash,
      text: reply.text,
      source: input.source,
      sentByUserId: input.userId ?? null,
      now,
    });
    if (!begun) throw notFound();
    if (!begun.isNew) {
      return this.replay(begun.reply, { deviceId, interactionId, requestHash });
    }
    await this.post(credentials, interaction, begun.reply.id, input, now);
    return (await this.find(deviceId, interactionId)).toJSON(new Date());
  }

  /**
   * The same request again changes nothing, and answers as the first one did:
   * a failure stays a failure (a new key tries again), and an answer still on
   * its way is never reported as posted.
   */
  private async replay(
    previous: Pick<
      InstagramReplyProps,
      "requestHash" | "status" | "errorReason"
    > & {
      interactionId: string | null;
    },
    request: { deviceId: string; interactionId: string; requestHash: string },
  ): Promise<InstagramInteractionDTO> {
    if (
      previous.requestHash !== request.requestHash ||
      previous.interactionId !== request.interactionId
    ) {
      throw new ConflictError(
        "This Idempotency-Key was already used with a different payload",
        undefined,
        ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
      );
    }
    if (previous.status === "FAILED")
      throw new InstagramReplyRefusedError(previous.errorReason);
    if (previous.status === "PENDING") {
      throw new InstagramUnreachableError(true);
    }
    const interaction = await this.find(
      request.deviceId,
      request.interactionId,
    );
    return interaction.toJSON(new Date());
  }

  private async post(
    credentials: InstagramCredentials,
    interaction: InstagramInteraction,
    replyId: string,
    { reply }: ReplyInstagramInteractionInput,
    now: Date,
  ): Promise<void> {
    let sent: SentReply;
    try {
      sent = await this.instagram.call(credentials, (access) =>
        this.ask(access, interaction, reply),
      );
    } catch (error) {
      await this.interactions.failReply(
        credentials.deviceId,
        replyId,
        error instanceof InstagramApiError ? error.reason : null,
        now,
      );
      if (
        error instanceof InstagramApiError &&
        error.reason === "private_reply_unavailable"
      ) {
        throw unavailable();
      }
      throw error;
    }
    // Outside of the try: Meta has it, so a failure to save that must not
    // look like a failure to send.
    await this.interactions.completeReply(credentials, replyId, sent, now);
  }

  /** In private, the message starts the chat with who commented, or continues
   *  it. */
  private async ask(
    access: InstagramAccess,
    interaction: InstagramInteraction,
    reply: ReplyInstagramInteractionDTO,
  ): Promise<SentReply> {
    if (reply.kind === "PRIVATE") {
      const sent = await this.graph.privateReply(
        access,
        interaction.commentId!,
        reply.text,
      );
      return { kind: "PRIVATE", mid: sent.mid, person: sent.person };
    }
    const commentId =
      interaction.kind === "MENTION"
        ? await this.graph.replyToMention(
            access,
            interaction.mediaId!,
            interaction.commentId,
            reply.text,
          )
        : await this.graph.replyToComment(
            access,
            interaction.commentId!,
            reply.text,
          );
    return { kind: "PUBLIC", commentId };
  }

  private async find(
    deviceId: string,
    id: string,
  ): Promise<InstagramInteraction> {
    const interaction = await this.interactions.find(deviceId, id);
    if (interaction) return interaction;
    throw notFound();
  }
}

const notFound = (): NotFoundError =>
  new NotFoundError("Interaction not found", undefined, ErrorCodes.NOT_FOUND);

const unavailable = (): ConflictError =>
  new ConflictError(
    "This cannot be answered this way any more",
    undefined,
    ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
  );
