import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  DownloadMediaUseCase,
  ListChatPreviewsUseCase,
  ListMessagesUseCase,
  MarkChatReadUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type { DownloadedMedia } from "@modules/devices/domain/provider/whatsapp-gateway.interface";

/**
 * Writes a file that a stranger sent. The browser must never interpret it as a
 * page of ours: it is always a download, whatever it claims to be.
 */
export function sendMedia(res: Response, media: DownloadedMedia): Response {
  const name = encodeURIComponent(media.fileName ?? "media");
  return res
    .status(200)
    .set({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    })
    .send(media.data);
}

/** The inbox of a device, for the dashboard. */
export class ConversationController {
  async listChats(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(ListChatPreviewsUseCase);
    const data = await useCase.execute(req.auth.accountId, id, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async listMessages(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(ListMessagesUseCase);
    const data = await useCase.execute(req.auth.accountId, id, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async markRead(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(MarkChatReadUseCase);
    const data = await useCase.execute(
      req.auth.accountId,
      id,
      req.body.chatJid,
    );
    return res.status(200).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<Response> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const useCase = container.resolve(DownloadMediaUseCase);
    const media = await useCase.execute(req.auth.accountId, id, messageId);
    return sendMedia(res, media);
  }
}
