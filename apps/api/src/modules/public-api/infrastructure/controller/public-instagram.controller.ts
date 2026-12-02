import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { readUpload, streamDownload } from "@core/http/helpers/file-transfer";
import { canUseDevice } from "@modules/account/domain/entity/api-token.entity";
import {
  ListChatsUseCase,
  ListMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import {
  GetInstagramInteractionUseCase,
  HideInstagramInteractionUseCase,
  ListInstagramInteractionsUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import {
  DownloadInstagramMediaUseCase,
  GetInstagramMessageUseCase,
  MarkInstagramChatReadUseCase,
  SendInstagramMessageUseCase,
  UploadInstagramMediaUseCase,
} from "@modules/instagram/application/use-case/messages";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { requireAccess } from "../middleware/api-token-auth.middleware";

/** Optional here, as in the other sends: without one, a repeated request sends
 *  twice. */
const keyOf = (req: Request): string =>
  req.header("idempotency-key")?.trim() || randomUUID();

const requiredKeyOf = (req: Request): string => {
  const key = req.header("idempotency-key")?.trim();
  if (!key) throw new BadRequestError("The Idempotency-Key header is required");
  return key;
};

/**
 * `/api/v1/instagram`, for integrations with a `pgo_` token. The scope and the
 * device are checked by the route (`requireApiScope`), and the type here: it
 * never reaches a device of WhatsApp.
 */
export class PublicInstagramController {
  async listChats(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(ListChatsUseCase)
      .execute(accountId, deviceId, req.body, "INSTAGRAM");
    return res.status(200).json({ ok: true, data });
  }

  async listMessages(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(ListMessagesUseCase)
      .execute(accountId, deviceId, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async markRead(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId, access } = await this.target(req);
    const data = await container
      .resolve(MarkInstagramChatReadUseCase)
      .execute(accountId, deviceId, req.body.chatId, access.allowedRecipients);
    return res.status(200).json({ ok: true, data });
  }

  async send(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId, access } = await this.target(req);
    const data = await container.resolve(SendInstagramMessageUseCase).execute({
      ...req.body,
      accountId,
      deviceId,
      idempotencyKey: keyOf(req),
      source: "api",
      allowedRecipients: access.allowedRecipients,
      allowMediaUrls: access.allowMediaUrls,
    });
    return res.status(202).json({ ok: true, data });
  }

  async getMessage(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(GetInstagramMessageUseCase)
      .execute(access.accountId, id, (deviceId) =>
        canUseDevice(access, deviceId),
      );
    return res.status(200).json({ ok: true, data });
  }

  async uploadMedia(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(UploadInstagramMediaUseCase)
      .execute(accountId, deviceId, readUpload(req));
    return res.status(201).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { accountId, deviceId } = await this.target(req);
    const { messageId } = req.params as { messageId: string };
    const media = await container
      .resolve(DownloadInstagramMediaUseCase)
      .execute(accountId, deviceId, messageId);
    await streamDownload(res, media);
  }

  async listInteractions(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(ListInstagramInteractionsUseCase)
      .execute(accountId, { ...req.body, deviceId });
    return res.status(200).json({ ok: true, data });
  }

  async getInteraction(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const { interactionId } = req.params as { interactionId: string };
    const data = await container
      .resolve(GetInstagramInteractionUseCase)
      .execute(accountId, deviceId, interactionId);
    return res.status(200).json({ ok: true, data });
  }

  async reply(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId, access } = await this.target(req);
    const { interactionId } = req.params as { interactionId: string };
    const data = await container
      .resolve(ReplyInstagramInteractionUseCase)
      .execute({
        accountId,
        deviceId,
        interactionId,
        reply: req.body,
        // A public answer cannot be undone: without a key, a retry posts twice.
        idempotencyKey: requiredKeyOf(req),
        source: "api",
        allowedRecipients: access.allowedRecipients,
      });
    return res.status(200).json({ ok: true, data });
  }

  async hide(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId, access } = await this.target(req);
    const { interactionId } = req.params as { interactionId: string };
    const data = await container
      .resolve(HideInstagramInteractionUseCase)
      .execute(
        accountId,
        deviceId,
        interactionId,
        req.body.hidden,
        access.allowedRecipients,
      );
    return res.status(200).json({ ok: true, data });
  }

  /** Reading chats works for any type of device, so the type is checked here. */
  private async target(req: Request) {
    const access = requireAccess(req);
    const { deviceId } = req.params as { deviceId: string };
    const device = await container
      .resolve<IDevicesRepository>(DI_TOKENS.DevicesRepository)
      .findInstagram(access.accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    return { access, accountId: access.accountId, deviceId };
  }
}
