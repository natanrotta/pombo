import { Request, Response } from "express";
import { container } from "tsyringe";
import type { SentMessageResponseDTO } from "@pingo/shared-types";
import { readUpload } from "@core/http/helpers/file-transfer";
import {
  GetSentMessageUseCase,
  ResendMessageUseCase,
  SendChannelMessageUseCase,
} from "@modules/conversations/application/use-case/channel-messages";
import { UploadMediaUseCase } from "@modules/conversations/application/use-case/uploads";
import type { SendDeviceMessageDTO } from "@modules/messaging/application/dto/message.dto";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Sends and their follow-up, for the dashboard. `202` means accepted, NOT
 * delivered: queued on a QR code device, taken by Meta on the others (a send
 * that Meta did not take answers with the error, and its message is FAILED).
 */
export class MessageController {
  /** A send of any device of the account, through its channel. The person at
   *  the dashboard may send to anyone and name any file. */
  async send(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const body = req.body as SendDeviceMessageDTO;
    const sent = await container.resolve(SendChannelMessageUseCase).execute({
      accountId: req.auth.accountId,
      deviceId: id,
      to: body.to,
      message: body.message,
      replyToMessageId: body.replyToMessageId,
      idempotencyKey: this.requireIdempotencyKey(req),
      source: "dashboard",
      allowedRecipients: [],
      recipientRule: "anyone",
      allowMediaUrls: true,
      // The outbox keeps who sent it, for the audit.
      userId: req.auth.userId,
    });
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  /** Sends a message that failed again, as a new one, under a new key. */
  async resend(req: Request, res: Response): Promise<Response> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const sent = await container.resolve(ResendMessageUseCase).execute({
      accountId: req.auth.accountId,
      deviceId: id,
      messageId,
      idempotencyKey: this.requireIdempotencyKey(req),
      source: "dashboard",
      allowedRecipients: [],
      recipientRule: "anyone",
      userId: req.auth.userId,
    });
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  /** Where a send of the device is, whatever its channel. */
  async getSent(req: Request, res: Response): Promise<Response> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const data = await container
      .resolve(GetSentMessageUseCase)
      .execute(req.auth.accountId, id, messageId);
    return res.status(200).json({ ok: true, data });
  }

  /** `POST /media`: the body is the file itself (`Content-Type`,
   *  `Content-Length`, and `X-File-Name` URL-encoded). Any device of the
   *  account sends it, for 24 h, with `media: { id }`. */
  async upload(req: Request, res: Response): Promise<Response> {
    const file = readUpload(req);
    const data = await container
      .resolve(UploadMediaUseCase)
      .execute(req.auth.accountId, {
        body: file.body,
        contentType: file.contentType,
        fileName: req.header("x-file-name") ? file.fileName : null,
        sizeBytes: file.sizeBytes,
      });
    return res.status(201).json({ ok: true, data });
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
}
