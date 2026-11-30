import { pipeline } from "node:stream/promises";
import { Request, Response } from "express";
import { container } from "tsyringe";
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
  type OfficialMediaDownload,
  SendOfficialMessageUseCase,
  UploadOfficialMediaUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import {
  ListTemplatesUseCase,
  SyncTemplatesUseCase,
} from "@modules/whatsapp-official/application/use-case/templates";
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
    const data = await uploadFrom(req, req.auth.accountId, id);
    return res.status(201).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const media = await container
      .resolve(DownloadOfficialMediaUseCase)
      .execute(req.auth.accountId, id, messageId);
    await streamMedia(res, media);
  }

  async listTemplates(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(ListTemplatesUseCase)
      .execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async syncTemplates(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(SyncTemplatesUseCase)
      .execute(req.auth.accountId, id);
    return res.status(202).json({ ok: true, data });
  }
}

/** The body is the file itself, which goes straight to Meta. */
export const uploadFrom = (req: Request, accountId: string, deviceId: string) =>
  container.resolve(UploadOfficialMediaUseCase).execute(accountId, deviceId, {
    body: req,
    contentType: req.header("content-type") ?? "",
    fileName: readFileName(req.header("x-file-name")),
    sizeBytes: Number(req.header("content-length") ?? 0),
  });

function readFileName(header: string | undefined): string {
  try {
    // By character: half of an emoji cannot be encoded again.
    return (
      [...decodeURIComponent(header ?? "")].slice(0, 240).join("") || "file"
    );
  } catch {
    throw new BadRequestError("The X-File-Name header must be URL-encoded");
  }
}

/**
 * Writes a file that a stranger sent. The browser must never interpret it as a
 * page of ours: it is always a download, whatever it claims to be.
 */
export async function streamMedia(
  res: Response,
  { body, fileName }: OfficialMediaDownload,
): Promise<void> {
  res.status(200).set({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName ?? "media")}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  try {
    await pipeline(body, res);
  } catch {
    // The headers are gone, so there is no error to answer with: the connection
    // is cut, and whoever downloads sees that it is not complete.
    res.destroy();
  }
}
