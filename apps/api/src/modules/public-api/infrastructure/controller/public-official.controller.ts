import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { container } from "tsyringe";
import { readUpload, streamDownload } from "@core/http/helpers/file-transfer";
import { canUseDevice } from "@modules/account/domain/entity/api-token.entity";
import {
  ListChatsUseCase,
  ListMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import {
  DownloadOfficialMediaUseCase,
  GetOfficialMessageUseCase,
  MarkOfficialChatReadUseCase,
  SendOfficialMessageUseCase,
  UploadOfficialMediaUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import { ListTemplatesUseCase } from "@modules/whatsapp-official/application/use-case/templates";
import { DI_TOKENS } from "@core/container/tokens";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { requireAccess } from "../middleware/api-token-auth.middleware";

/**
 * `/api/v1/official`, for integrations with a `pgo_` token. The scope and the
 * device are checked by the route (`requireApiScope`). It never reaches an
 * unofficial device, and the other routes never reach an official one.
 */
export class PublicOfficialController {
  async listChats(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(ListChatsUseCase)
      .execute(accountId, deviceId, req.body, "WHATSAPP_OFFICIAL");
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
      .resolve(MarkOfficialChatReadUseCase)
      .execute(accountId, deviceId, req.body.chatId, access.allowedRecipients);
    return res.status(200).json({ ok: true, data });
  }

  async send(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId, access } = await this.target(req);
    const data = await container.resolve(SendOfficialMessageUseCase).execute({
      ...req.body,
      accountId,
      deviceId,
      // Optional here: without one, a repeated request sends twice.
      idempotencyKey: req.header("idempotency-key")?.trim() || randomUUID(),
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
      .resolve(GetOfficialMessageUseCase)
      .execute(access.accountId, id, (deviceId) =>
        canUseDevice(access, deviceId),
      );
    return res.status(200).json({ ok: true, data });
  }

  async uploadMedia(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(UploadOfficialMediaUseCase)
      .execute(accountId, deviceId, readUpload(req));
    return res.status(201).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { accountId, deviceId } = await this.target(req);
    const { messageId } = req.params as { messageId: string };
    const media = await container
      .resolve(DownloadOfficialMediaUseCase)
      .execute(accountId, deviceId, messageId);
    await streamDownload(res, media);
  }

  async listTemplates(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = await this.target(req);
    const data = await container
      .resolve(ListTemplatesUseCase)
      .execute(accountId, deviceId);
    return res.status(200).json({ ok: true, data });
  }

  /** Reading chats works for any type of device, so the type is checked here. */
  private async target(req: Request) {
    const access = requireAccess(req);
    const { deviceId } = req.params as { deviceId: string };
    const device = await container
      .resolve<IDevicesRepository>(DI_TOKENS.DevicesRepository)
      .findOfficial(access.accountId, deviceId);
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
