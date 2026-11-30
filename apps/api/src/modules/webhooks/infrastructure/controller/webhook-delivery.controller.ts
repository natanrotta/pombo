import { Request, Response } from "express";
import { container } from "tsyringe";
import {
  ListDeadDeliveriesUseCase,
  ResendDeliveryUseCase,
} from "@modules/webhooks/application/use-case/webhooks";

/** The webhooks that failed for good, for the dashboard. */
export class WebhookDeliveryController {
  async listDead(req: Request, res: Response): Promise<Response> {
    const { id } = req.params as { id: string };
    const useCase = container.resolve(ListDeadDeliveriesUseCase);
    const data = await useCase.execute(req.auth.accountId, id);
    return res.status(200).json({ ok: true, data });
  }

  async resend(req: Request, res: Response): Promise<Response> {
    const { id, deliveryId } = req.params as {
      id: string;
      deliveryId: string;
    };
    const useCase = container.resolve(ResendDeliveryUseCase);
    await useCase.execute(req.auth.accountId, id, deliveryId);
    return res.status(202).json({ ok: true });
  }
}
