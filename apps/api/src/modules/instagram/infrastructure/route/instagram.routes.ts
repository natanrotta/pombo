import { Router } from "express";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { credentialsRateLimit } from "@core/http/middlewares/meta-credentials-rate-limit.middleware";
import {
  HideInstagramInteractionDTOSchema,
  InstagramInteractionParamSchema,
  InstagramInteractionsByIdsDTOSchema,
  InstagramPostParamSchema,
  MarkInstagramChatReadDTOSchema,
  RegisterInstagramDeviceDTOSchema,
  ReplyInstagramInteractionDTOSchema,
  UpdateInstagramCredentialsDTOSchema,
} from "@modules/instagram/application/dto/instagram.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { InstagramController } from "../controller/instagram.controller";

const instagramRoutes = Router();
const controller = new InstagramController();

instagramRoutes.use(authMiddleware());

instagramRoutes.get(
  "/setup",
  asyncHandler(controller.getSetup.bind(controller)),
);

instagramRoutes.post(
  "/devices",
  credentialsRateLimit,
  validateRequest({ body: RegisterInstagramDeviceDTOSchema }),
  asyncHandler(controller.register.bind(controller)),
);

instagramRoutes.patch(
  "/devices/:id/credentials",
  credentialsRateLimit,
  validateRequest({
    params: UuidParamSchema,
    body: UpdateInstagramCredentialsDTOSchema,
  }),
  asyncHandler(controller.updateCredentials.bind(controller)),
);

instagramRoutes.delete(
  "/devices/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.remove.bind(controller)),
);

instagramRoutes.post(
  "/devices/:id/chats/read",
  validateRequest({
    params: UuidParamSchema,
    body: MarkInstagramChatReadDTOSchema,
  }),
  asyncHandler(controller.markRead.bind(controller)),
);

instagramRoutes.get(
  "/devices/:id/media/:messageId/preview",
  validateRequest({
    params: UuidParamSchema.extend({ messageId: z.string().uuid() }),
  }),
  asyncHandler(controller.previewMedia.bind(controller)),
);

instagramRoutes.get(
  "/devices/:id/posts/:mediaId/preview",
  validateRequest({ params: InstagramPostParamSchema }),
  asyncHandler(controller.previewPost.bind(controller)),
);

// A POST: the ids of what is on screen.
instagramRoutes.post(
  "/devices/:id/interactions/by-ids",
  validateRequest({
    params: UuidParamSchema,
    body: InstagramInteractionsByIdsDTOSchema,
  }),
  asyncHandler(controller.getInteractionsByIds.bind(controller)),
);

instagramRoutes.post(
  "/devices/:id/interactions/:interactionId/reply",
  validateRequest({
    params: InstagramInteractionParamSchema,
    body: ReplyInstagramInteractionDTOSchema,
  }),
  asyncHandler(controller.reply.bind(controller)),
);

instagramRoutes.post(
  "/devices/:id/interactions/:interactionId/hide",
  validateRequest({
    params: InstagramInteractionParamSchema,
    body: HideInstagramInteractionDTOSchema,
  }),
  asyncHandler(controller.hide.bind(controller)),
);

export { instagramRoutes };
