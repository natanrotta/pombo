import { Router } from "express";
import { container } from "tsyringe";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { WebhookDeliveryController } from "../controller/webhook-delivery.controller";

const webhookDeliveryRoutes = Router();
const controller = container.resolve(WebhookDeliveryController);
const guard = authMiddleware();

webhookDeliveryRoutes.get(
  "/devices/:id/webhook-deliveries",
  guard,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.listDead.bind(controller)),
);

webhookDeliveryRoutes.post(
  "/devices/:id/webhook-deliveries/:deliveryId/resend",
  guard,
  validateRequest({
    params: UuidParamSchema.extend({ deliveryId: z.string().uuid() }),
  }),
  asyncHandler(controller.resend.bind(controller)),
);

export { webhookDeliveryRoutes };
