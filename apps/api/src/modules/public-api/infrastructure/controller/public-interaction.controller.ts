import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  GetInstagramInteractionUseCase,
  HideInstagramInteractionUseCase,
  ListInstagramInteractionsUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import { BadRequestError } from "@shared/error";
import { requireAccess } from "../middleware/api-token-auth.middleware";
import { deviceOf } from "../middleware/require-device.middleware";

/**
 * `/devices/:deviceId/interactions`: the comments and mentions of a device whose
 * channel has them (`comments`, checked by the route).
 */
export class PublicInteractionController {
  async list(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListInstagramInteractionsUseCase)
      .execute(requireAccess(req).accountId, {
        ...req.body,
        deviceId: deviceOf(res).id,
      });
    return res.status(200).json({ ok: true, data });
  }

  async get(req: Request, res: Response): Promise<Response> {
    const { interactionId } = req.params as { interactionId: string };
    const data = await container
      .resolve(GetInstagramInteractionUseCase)
      .execute(requireAccess(req).accountId, deviceOf(res).id, interactionId);
    return res.status(200).json({ ok: true, data });
  }

  async reply(req: Request, res: Response): Promise<Response> {
    const { accountId, allowedRecipients } = requireAccess(req);
    const { interactionId } = req.params as { interactionId: string };
    // A public answer cannot be undone: without a key, a retry posts twice.
    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new BadRequestError("The Idempotency-Key header is required");
    }
    const data = await container
      .resolve(ReplyInstagramInteractionUseCase)
      .execute({
        accountId,
        deviceId: deviceOf(res).id,
        interactionId,
        reply: req.body,
        idempotencyKey,
        source: "api",
        allowedRecipients,
      });
    return res.status(200).json({ ok: true, data });
  }

  async hide(req: Request, res: Response): Promise<Response> {
    const { accountId, allowedRecipients } = requireAccess(req);
    const { interactionId } = req.params as { interactionId: string };
    const data = await container
      .resolve(HideInstagramInteractionUseCase)
      .execute(
        accountId,
        deviceOf(res).id,
        interactionId,
        (req.body as { hidden: boolean }).hidden,
        allowedRecipients,
      );
    return res.status(200).json({ ok: true, data });
  }
}
