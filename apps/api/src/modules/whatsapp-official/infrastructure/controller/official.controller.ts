import { Request, Response } from "express";
import { container } from "tsyringe";
import { readUpload, streamDownload } from "@core/http/helpers/file-transfer";
import {
  DeleteOfficialDeviceUseCase,
  GetOfficialSetupUseCase,
  RegisterOfficialDeviceUseCase,
  UpdateOfficialCredentialsUseCase,
} from "@modules/whatsapp-official/application/use-case/devices";
import {
  DownloadOfficialMediaUseCase,
  GetOfficialMessageUseCase,
  MarkOfficialChatReadUseCase,
  SendOfficialMessageUseCase,
  UploadOfficialMediaUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import {
  ListAccountTemplatesUseCase,
  ListTemplatesUseCase,
  SyncAccountTemplatesUseCase,
} from "@modules/whatsapp-official/application/use-case/templates";
import type { ListAccountTemplatesQuery } from "@modules/whatsapp-official/application/dto/template.dto";
import { BadRequestError } from "@shared/error";

/** The official devices, for the dashboard. */
export class OfficialController {
  async getSetup(_req: Request, res: Response): Promise<Response> {
    const data = container.resolve(GetOfficialSetupUseCase).execute();
    return res.status(200).json({ ok: true, data });
  }

  async register(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const data = await container
      .resolve(RegisterOfficialDeviceUseCase)
      .execute(accountId, userId, req.body);
    return res.status(201).json({ ok: true, data });
  }

  async updateCredentials(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(UpdateOfficialCredentialsUseCase)
      .execute(accountId, userId, id, req.body.token);
    return res.status(200).json({ ok: true, data });
  }

  async remove(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as { id: string };
    await container
      .resolve(DeleteOfficialDeviceUseCase)
      .execute(accountId, userId, id);
    return res.status(204).send();
  }

  async send(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as { id: string };
    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new BadRequestError("The Idempotency-Key header is required");
    }
    const data = await container.resolve(SendOfficialMessageUseCase).execute({
      ...req.body,
      accountId,
      deviceId: id,
      idempotencyKey,
      source: "dashboard",
      userId,
    });
    return res.status(202).json({ ok: true, data });
  }

  async getMessage(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(GetOfficialMessageUseCase)
      .execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async markRead(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(MarkOfficialChatReadUseCase)
      .execute(req.auth.accountId, id, req.body.chatId);
    return res.status(200).json({ ok: true, data });
  }

  async uploadMedia(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(UploadOfficialMediaUseCase)
      .execute(req.auth.accountId, id, readUpload(req));
    return res.status(201).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const media = await container
      .resolve(DownloadOfficialMediaUseCase)
      .execute(req.auth.accountId, id, messageId);
    await streamDownload(res, media);
  }

  async listTemplates(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(ListTemplatesUseCase)
      .execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  /** Of every official device, or of the WABA of one. */
  async listAccountTemplates(req: Request, res: Response): Promise<Response> {
    const { deviceId } = req.query as ListAccountTemplatesQuery;
    const data = await container
      .resolve(ListAccountTemplatesUseCase)
      .execute(req.auth.accountId, deviceId ?? null);
    return res.status(200).json({ ok: true, data });
  }

  async syncAccountTemplates(req: Request, res: Response): Promise<Response> {
    const { deviceId } = req.body as { deviceId?: string };
    const data = await container
      .resolve(SyncAccountTemplatesUseCase)
      .execute(req.auth.accountId, deviceId ?? null);
    return res.status(202).json({ ok: true, data });
  }
}
