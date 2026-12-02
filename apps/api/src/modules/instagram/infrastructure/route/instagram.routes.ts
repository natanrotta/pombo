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
  SendInstagramMessageDTOSchema,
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
  "/devices/:id/messages",
  validateRequest({
    params: UuidParamSchema,
    body: SendInstagramMessageDTOSchema,
  }),
  asyncHandler(controller.send.bind(controller)),
);

instagramRoutes.get(
  "/messages/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.getMessage.bind(controller)),
);

instagramRoutes.post(
  "/devices/:id/chats/read",
  validateRequest({
    params: UuidParamSchema,
    body: MarkInstagramChatReadDTOSchema,
  }),
  asyncHandler(controller.markRead.bind(controller)),
);

instagramRoutes.post(
  "/devices/:id/media",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.uploadMedia.bind(controller)),
);

instagramRoutes.get(
  "/devices/:id/media/:messageId",
  validateRequest({
    params: UuidParamSchema.extend({ messageId: z.string().uuid() }),
  }),
  asyncHandler(controller.downloadMedia.bind(controller)),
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

// Before `/:interactionId`. A POST: the ids of what is on screen.
instagramRoutes.post(
  "/devices/:id/interactions/by-ids",
  validateRequest({
    params: UuidParamSchema,
    body: InstagramInteractionsByIdsDTOSchema,
  }),
  asyncHandler(controller.getInteractionsByIds.bind(controller)),
);

instagramRoutes.get(
  "/devices/:id/interactions/:interactionId",
  validateRequest({ params: InstagramInteractionParamSchema }),
  asyncHandler(controller.getInteraction.bind(controller)),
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
