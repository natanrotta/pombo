import { Router } from "express";
import { asyncHandler } from "@core/http/middlewares";
import { readWebhookBody } from "@core/http/middlewares/meta-webhook-body.middleware";
import { InstagramWebhookController } from "../controller/instagram-webhook.controller";

const instagramWebhookRoutes = Router();
const controller = new InstagramWebhookController();

instagramWebhookRoutes.get(
  "/",
  asyncHandler(controller.verify.bind(controller)),
);

// There is no rate limit on purpose: Meta's servers share a few addresses, and
// whatever we refuse comes back for 36 hours. `readWebhookBody` bounds what a
// stranger can use.
instagramWebhookRoutes.post(
  "/",
  readWebhookBody(),
  asyncHandler(controller.receive.bind(controller)),
);

export { instagramWebhookRoutes };
