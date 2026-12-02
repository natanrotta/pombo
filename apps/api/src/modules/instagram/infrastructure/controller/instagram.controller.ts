import type { Request, Response } from "express";
import { container } from "tsyringe";
import { readUpload, streamDownload } from "@core/http/helpers/file-transfer";
import {
  DeleteInstagramDeviceUseCase,
  GetInstagramSetupUseCase,
  RegisterInstagramDeviceUseCase,
  UpdateInstagramCredentialsUseCase,
} from "@modules/instagram/application/use-case/devices";
import {
  GetInstagramInteractionUseCase,
  GetInstagramInteractionsByIdsUseCase,
  HideInstagramInteractionUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import {
  DownloadInstagramMediaUseCase,
  GetInstagramMessageUseCase,
  MarkInstagramChatReadUseCase,
  PreviewInstagramPostUseCase,
  SendInstagramMessageUseCase,
  UploadInstagramMediaUseCase,
} from "@modules/instagram/application/use-case/messages";
import { BadRequestError } from "@shared/error";

type Params = {
  id: string;
  interactionId: string;
  messageId: string;
  mediaId: string;
};

/** The picture of a post changes little, and each one is a call to Meta. */
const PREVIEW_MAX_AGE_SECONDS = 300;

/** A send or an answer leaves to Instagram: a retry must not repeat it. */
function requireIdempotencyKey(req: Request): string {
  const key = req.header("idempotency-key")?.trim();
  if (!key) throw new BadRequestError("The Idempotency-Key header is required");
  return key;
}

/** The Instagram devices, for the dashboard. */
export class InstagramController {
  async getSetup(_req: Request, res: Response): Promise<Response> {
    const data = container.resolve(GetInstagramSetupUseCase).execute();
    return res.status(200).json({ ok: true, data });
  }

  async register(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const data = await container
      .resolve(RegisterInstagramDeviceUseCase)
      .execute(accountId, userId, req.body);
    return res.status(201).json({ ok: true, data });
  }

  async updateCredentials(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as Params;
    const data = await container
      .resolve(UpdateInstagramCredentialsUseCase)
      .execute(accountId, userId, id, req.body.token);
    return res.status(200).json({ ok: true, data });
  }

  async remove(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as Params;
    await container
      .resolve(DeleteInstagramDeviceUseCase)
      .execute(accountId, userId, id);
    return res.status(204).send();
  }

  async send(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id } = req.params as Params;
    const data = await container.resolve(SendInstagramMessageUseCase).execute({
      ...req.body,
      accountId,
      deviceId: id,
      idempotencyKey: requireIdempotencyKey(req),
      source: "dashboard",
      userId,
    });
    return res.status(202).json({ ok: true, data });
  }

  async getMessage(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as Params;
    const data = await container
      .resolve(GetInstagramMessageUseCase)
      .execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async markRead(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as Params;
    const data = await container
      .resolve(MarkInstagramChatReadUseCase)
      .execute(req.auth.accountId, id, req.body.chatId);
    return res.status(200).json({ ok: true, data });
  }

  async uploadMedia(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as Params;
    const data = await container
      .resolve(UploadInstagramMediaUseCase)
      .execute(req.auth.accountId, id, readUpload(req));
    return res.status(201).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { id, messageId } = req.params as Params;
    const media = await container
      .resolve(DownloadInstagramMediaUseCase)
      .execute(req.auth.accountId, id, messageId);
    await streamDownload(res, media);
  }

  /** The picture of a shared post or a story mention, inside its bubble. */
  async previewMedia(req: Request, res: Response): Promise<void> {
    const { id, messageId } = req.params as Params;
    const media = await container
      .resolve(DownloadInstagramMediaUseCase)
      .execute(req.auth.accountId, id, messageId, { preview: true });
    await streamDownload(res, media, {
      maxAgeSeconds: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  async previewPost(req: Request, res: Response): Promise<void> {
    const { id, mediaId } = req.params as Params;
    const media = await container
      .resolve(PreviewInstagramPostUseCase)
      .execute(req.auth.accountId, id, mediaId);
    await streamDownload(res, media, {
      maxAgeSeconds: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  async getInteractionsByIds(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as Params;
    const data = await container
      .resolve(GetInstagramInteractionsByIdsUseCase)
      .execute(req.auth.accountId, id, req.body.ids);
    return res.status(200).json({ ok: true, data });
  }

  async getInteraction(req: Request, res: Response): Promise<Response> {
    const { id, interactionId } = req.params as Params;
    const data = await container
      .resolve(GetInstagramInteractionUseCase)
      .execute(req.auth.accountId, id, interactionId);
    return res.status(200).json({ ok: true, data });
  }

  async reply(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const { id, interactionId } = req.params as Params;
    const data = await container
      .resolve(ReplyInstagramInteractionUseCase)
      .execute({
        accountId,
        deviceId: id,
        interactionId,
        reply: req.body,
        idempotencyKey: requireIdempotencyKey(req),
        source: "dashboard",
        userId,
      });
    return res.status(200).json({ ok: true, data });
  }

  async hide(req: Request, res: Response): Promise<Response> {
    const { id, interactionId } = req.params as Params;
    const data = await container
      .resolve(HideInstagramInteractionUseCase)
      .execute(req.auth.accountId, id, interactionId, req.body.hidden);
    return res.status(200).json({ ok: true, data });
  }
}
