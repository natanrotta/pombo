import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  ListMessagesUseCase,
  MarkChatReadUseCase,
} from "@modules/conversations/application/use-case/conversations";
import {
  GetInboxSummaryUseCase,
  ListInboxUseCase,
  SearchInboxMessagesUseCase,
} from "@modules/conversations/application/use-case/inbox";
import { ReadMediaUseCase } from "@modules/conversations/application/use-case/media";
import { streamMedia } from "./media.controller";

/** The inbox, for the dashboard. */
export class ConversationController {
  async listChats(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(ListInboxUseCase);
    const data = await useCase.execute(req.auth.accountId, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async summary(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(GetInboxSummaryUseCase);
    const data = await useCase.execute(req.auth.accountId);
    return res.status(200).json({ ok: true, data });
  }

  async searchMessages(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(SearchInboxMessagesUseCase);
    const data = await useCase.execute(req.auth.accountId, req.body);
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

  /** Always an opaque download: the dashboard saves it, never shows it. */
  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { id, messageId } = req.params as { id: string; messageId: string };
    const file = await container
      .resolve(ReadMediaUseCase)
      .byMessage(req.auth.accountId, id, messageId);
    if (file.kind === "file") return streamMedia(res, file, false);
    res.redirect(302, file.url);
  }
}
