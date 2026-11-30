import { Request, Response } from "express";
import { container } from "tsyringe";
import type { MediaBody } from "@modules/messaging/application/dto/message.dto";
import { toMediaMessage } from "@modules/messaging/application/dto/message.dto";
import {
  GetMessageStatusUseCase,
  GetQueueSummaryUseCase,
  ListReviewMessagesUseCase,
  type ReviewAction,
  ReviewMessageUseCase,
  SendMessageUseCase,
} from "@modules/messaging/application/use-case/messages";
import type { SendRecipient } from "@modules/messaging/application/use-case/messages/send-message.use-case";
import type { MediaMessageType } from "@modules/messaging/domain/value-object/message-type";
import type { OutgoingMessage } from "@modules/messaging/domain/value-object/outgoing-content";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Sends and their follow-up, for the dashboard. `202` means queued, NOT
 * delivered.
 */
export class MessageController {
  async send(req: Request, res: Response): Promise<Response> {
    const { phone, text } = req.body;
    return this.enqueue(req, res, { phone }, { type: "text", text });
  }

  async sendToChat(req: Request, res: Response): Promise<Response> {
    const { chatJid, text, quotedMessageId } = req.body;
    return this.enqueue(
      req,
      res,
      { chatJid },
      { type: "text", text, quotedMessageId },
    );
  }

  async sendToGroup(req: Request, res: Response): Promise<Response> {
    const { groupJid, text } = req.body;
    return this.enqueue(
      req,
      res,
      { chatJid: groupJid },
      { type: "text", text },
    );
  }

  sendImage = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "image");
  sendAudio = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "audio");
  sendVideo = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "video");
  sendDocument = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "document");

  private async sendMedia(
    req: Request,
    res: Response,
    type: MediaMessageType,
  ): Promise<Response> {
    const { phone, ...body } = req.body as MediaBody & { phone: string };
    return this.enqueue(req, res, { phone }, toMediaMessage(type, body));
  }

  private async enqueue(
    req: Request,
    res: Response,
    recipient: SendRecipient,
    message: OutgoingMessage,
  ): Promise<Response> {
    const { id } = req.params as { id: string };
    const idempotencyKey = this.requireIdempotencyKey(req);
    const data = await container.resolve(SendMessageUseCase).execute({
      accountId: req.auth.accountId,
      deviceId: id,
      recipient,
      message,
      idempotencyKey,
      source: "dashboard",
      userId: req.auth.userId,
    });
    return res.status(202).json({ ok: true, data });
  }

  private requireIdempotencyKey(req: Request): string {
    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new BadRequestError(
        "The Idempotency-Key header is required",
        undefined,
        ErrorCodes.BAD_REQUEST,
      );
    }
    return idempotencyKey;
  }

  async getStatus(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(GetMessageStatusUseCase);
    const data = await useCase.execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async getQueueSummary(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(GetQueueSummaryUseCase);
    const data = await useCase.execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }

  async listForReview(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(ListReviewMessagesUseCase);
    const data = await useCase.execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }

  approve = (req: Request, res: Response): Promise<Response> =>
    this.review(req, res, "approve");
  reject = (req: Request, res: Response): Promise<Response> =>
    this.review(req, res, "reject");
  resend = (req: Request, res: Response): Promise<Response> =>
    this.review(req, res, "resend");

  private async review(
    req: Request,
    res: Response,
    action: ReviewAction,
  ): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container.resolve(ReviewMessageUseCase).execute({
      accountId: req.auth.accountId,
      userId: req.auth.userId,
      messageId: id,
      action,
    });
    return res.status(200).json({ ok: true, data });
  }
}
