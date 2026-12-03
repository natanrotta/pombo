import { Router } from "express";
import { container } from "tsyringe";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { TestWebhookDTOSchema } from "@modules/webhooks/application/dto/webhook-test.dto";
import { WebhookDeliveryController } from "../controller/webhook-delivery.controller";
import { webhookTestRateLimit } from "../middleware/webhook-test-rate-limit.middleware";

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

// Posts to the customer's URL now: rate-limited per account and per device,
// after the validation, so a malformed request spends nothing.
webhookDeliveryRoutes.post(
  "/devices/:id/webhooks/test",
  guard,
  validateRequest({ params: UuidParamSchema, body: TestWebhookDTOSchema }),
  ...webhookTestRateLimit,
  asyncHandler(controller.test.bind(controller)),
);

export { webhookDeliveryRoutes };
