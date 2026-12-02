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
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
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
 * Answers a comment or a mention, in the post or, once, in private. Meta has no
 * idempotency key: the answer is saved as SENDING before Meta is asked, and one
 * whose result is lost stays UNCERTAIN, never posted again by itself.
 */
@injectable()
export class ReplyInstagramInteractionUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramInteractionsRepository)
    private readonly interactions: IInstagramInteractionsRepository,
    @inject(DI_TOKENS.InstagramInboxRepository)
    private readonly inbox: IInstagramInboxRepository,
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
    const { reply: started, isNew } = await this.interactions.startReply({
      deviceId,
      interactionId,
      kind: reply.kind,
      idempotencyKey,
      requestHash,
      text: reply.text,
      source: input.source,
      sentByUserId: input.userId ?? null,
    });
    if (!isNew) {
      return this.replay(
        { ...started, interactionId },
        { deviceId, interactionId, requestHash },
      );
    }
    await this.post(credentials, interaction, started.id, input, now);
    return (await this.find(deviceId, interactionId)).toJSON(new Date());
  }

  /**
   * The same request again changes nothing, and answers as the first one did:
   * a refusal stays a refusal (a new key tries again), and an answer whose
   * result is unknown, or still on its way, is never reported as posted.
   */
  private async replay(
    previous: Pick<
      InstagramReplyProps,
      "requestHash" | "status" | "errorReason"
    > & {
      interactionId: string;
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
    if (previous.status === "SENDING" || previous.status === "UNCERTAIN") {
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
    { reply, source, userId }: ReplyInstagramInteractionInput,
    now: Date,
  ): Promise<void> {
    let externalId: string;
    try {
      externalId = await this.instagram.call(credentials, (access) =>
        reply.kind === "PRIVATE"
          ? this.privateReply(access, credentials, interaction, {
              text: reply.text,
              source,
              userId: userId ?? null,
              now,
            })
          : interaction.kind === "MENTION"
            ? this.graph.replyToMention(
                access,
                interaction.mediaId!,
                interaction.commentId,
                reply.text,
              )
            : this.graph.replyToComment(
                access,
                interaction.commentId!,
                reply.text,
              ),
      );
    } catch (error) {
      const isRefusal =
        error instanceof InstagramApiError && !error.mayHaveArrived;
      const didNotLeave =
        error instanceof InstagramUnreachableError && !error.mayHaveArrived;
      await this.interactions.finishReply(replyId, {
        status: isRefusal || didNotLeave ? "FAILED" : "UNCERTAIN",
        externalId: null,
        errorReason: error instanceof InstagramApiError ? error.reason : null,
      });
      if (
        error instanceof InstagramApiError &&
        error.reason === "private_reply_unavailable"
      ) {
        throw unavailable();
      }
      throw error;
    }
    await this.interactions.finishReply(replyId, {
      status: "SERVER_ACK",
      externalId,
      errorReason: null,
    });
    // The answer in public is also ours in the chat of what it answers.
    if (reply.kind === "PUBLIC") {
      await this.inbox.savePublicReply(credentials, {
        interactionId: interaction.id,
        commentId: externalId,
        text: reply.text,
        source,
        sentByUserId: userId ?? null,
        occurredAt: now,
      });
    }
  }

  /** The message starts the chat with who commented, or continues it: the
   *  one of the comment, which joins it. */
  private async privateReply(
    access: InstagramAccess,
    credentials: InstagramCredentials,
    interaction: InstagramInteraction,
    message: {
      text: string;
      source: MessageSource;
      userId: string | null;
      now: Date;
    },
  ): Promise<string> {
    const sent = await this.graph.privateReply(
      access,
      interaction.commentId!,
      message.text,
    );
    await this.inbox.saveSentMessage(credentials, {
      person: sent.person,
      interactionId: interaction.id,
      username: interaction.username,
      mid: sent.mid,
      text: message.text,
      source: message.source,
      sentByUserId: message.userId,
      occurredAt: message.now,
    });
    return sent.mid;
  }

  private async find(
    deviceId: string,
    id: string,
  ): Promise<InstagramInteraction> {
    const interaction = await this.interactions.find(deviceId, id);
    if (interaction) return interaction;
    throw new NotFoundError(
      "Interaction not found",
      undefined,
      ErrorCodes.NOT_FOUND,
    );
  }
}

const unavailable = (): ConflictError =>
  new ConflictError(
    "This cannot be answered this way any more",
    undefined,
    ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
  );
