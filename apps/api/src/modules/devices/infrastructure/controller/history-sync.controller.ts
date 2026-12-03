import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  CancelHistorySyncUseCase,
  ListHistorySyncsUseCase,
  StartHistorySyncUseCase,
} from "@modules/devices/application/use-case/history-syncs";
import type { ListHistorySyncsDTO } from "@modules/devices/application/dto/history-sync.dto";

/** The imports of the WhatsApp Web history. Every route sits behind the
 *  session (`history-sync.routes.ts`). */
export class HistorySyncController {
  async start(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(StartHistorySyncUseCase);
    const result = await useCase.execute(req.auth.accountId, id);
    return res.status(202).json({ ok: true, data: result });
  }

  async list(req: Request, res: Response): Promise<Response> {
    const useCase = container.resolve(ListHistorySyncsUseCase);
    const result = await useCase.execute(
      req.auth.accountId,
      req.query as unknown as ListHistorySyncsDTO,
    );
    return res.status(200).json({ ok: true, data: result });
  }

  async cancel(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(CancelHistorySyncUseCase);
    const result = await useCase.execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data: result });
  }
}
