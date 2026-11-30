import { inject, injectable } from "tsyringe";
import type { MessageStatusResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { REJECTED_REASON } from "@modules/messaging/domain/entity/outbox-message.entity";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export type ReviewAction = "approve" | "reject" | "resend";

export interface ReviewMessageInput {
  accountId: string;
  userId: string;
  messageId: string;
  action: ReviewAction;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * A person's decision about a message: approve or reject a held one, or send an
 * uncertain or failed one again. A resend keeps its WhatsApp id, so if the first
 * try did leave, the phone has a chance to recognize it as the same message.
 */
@injectable()
export class ReviewMessageUseCase {
  constructor(
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute({
    accountId,
    userId,
    messageId,
    action,
  }: ReviewMessageInput): Promise<MessageStatusResponseDTO> {
    const message = await this.outbox.findById(accountId, messageId);
    if (!message) throw this.notFound();

    const allowed =
      action === "resend" ? message.canResend : message.status === "HELD";
    // The status is checked again inside the update, so a receipt or another
    // person acting in between wins over this decision.
    const moved =
      allowed &&
      (await this.outbox.transition(
        accountId,
        message.id,
        [message.status],
        action === "reject"
          ? { status: "FAILED", failureReason: REJECTED_REASON }
          : {
              status: "PENDING",
              failureReason: null,
              requeueUntil: new Date(
                Date.now() + this.config.OUTBOX_TTL_HOURS * HOUR_MS,
              ),
            },
      ));
    if (!moved) {
      throw new ConflictError(
        "The message changed state",
        undefined,
        ErrorCodes.MESSAGE_STATE_CONFLICT,
      );
    }
    this.logger.info(
      { accountId, userId, messageId: message.id, action },
      "message reviewed",
    );

    const updated = await this.outbox.findById(accountId, message.id);
    if (!updated) throw this.notFound();
    return updated.toJSON();
  }

  private notFound(): NotFoundError {
    return new NotFoundError(
      "Message not found",
      undefined,
      ErrorCodes.MESSAGE_NOT_FOUND,
    );
  }
}
