import type { Request, Response } from "express";
import { container } from "tsyringe";
import { streamDownload } from "@core/http/helpers/file-transfer";
import {
  DeleteInstagramDeviceUseCase,
  GetInstagramSetupUseCase,
  InstagramLoginSignupUseCase,
  InstagramSignupUseCase,
  ListSignupInstagramAccountsUseCase,
  RegisterInstagramDeviceUseCase,
  RunInstagramHealthCheckUseCase,
  UpdateInstagramCredentialsUseCase,
} from "@modules/instagram/application/use-case/devices";
import {
  GetInstagramInteractionsByIdsUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import {
  DownloadInstagramMediaUseCase,
  MarkInstagramChatReadUseCase,
  PreviewInstagramPostUseCase,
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

/** An answer leaves to Instagram: a retry must not repeat it. */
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

  async listSignupAccounts(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListSignupInstagramAccountsUseCase)
      .execute(req.body.accessToken);
    return res.status(200).json({ ok: true, data });
  }

  async signup(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const data = await container
      .resolve(InstagramSignupUseCase)
      .execute(accountId, userId, req.body);
    return res.status(201).json({ ok: true, data });
  }

  async instagramLoginSignup(req: Request, res: Response): Promise<Response> {
    const { accountId, userId } = req.auth;
    const data = await container
      .resolve(InstagramLoginSignupUseCase)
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

  async checkHealth(req: Request, res: Response): Promise<Response> {
    const { accountId } = req.auth;
    const { id } = req.params as Params;
    const data = await container
      .resolve(RunInstagramHealthCheckUseCase)
      .execute(accountId, id);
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

  async markRead(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as Params;
    const data = await container
      .resolve(MarkInstagramChatReadUseCase)
      .execute(req.auth.accountId, id, req.body.chatId);
    return res.status(200).json({ ok: true, data });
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
}
