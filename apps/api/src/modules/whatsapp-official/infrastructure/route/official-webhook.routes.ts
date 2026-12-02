import { Router } from "express";
import { asyncHandler } from "@core/http/middlewares";
import { OfficialWebhookController } from "../controller/official-webhook.controller";
import { readWebhookBody } from "@core/http/middlewares/meta-webhook-body.middleware";

const officialWebhookRoutes = Router();
const controller = new OfficialWebhookController();

officialWebhookRoutes.get(
  "/",
  asyncHandler(controller.verify.bind(controller)),
);

// There is no rate limit on purpose: Meta's servers share a few addresses, and
// whatever we refuse comes back for 7 days. `readWebhookBody` bounds what a
// stranger can use.
officialWebhookRoutes.post(
  "/",
  readWebhookBody(),
  asyncHandler(controller.receive.bind(controller)),
);

export { officialWebhookRoutes };
