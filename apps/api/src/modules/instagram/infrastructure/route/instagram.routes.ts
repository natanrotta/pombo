import { Router } from "express";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { credentialsRateLimit } from "@core/http/middlewares/meta-credentials-rate-limit.middleware";
import {
  InstagramInteractionParamSchema,
  InstagramInteractionsByIdsDTOSchema,
  InstagramLoginSignupDTOSchema,
  InstagramPostParamSchema,
  InstagramSignupDTOSchema,
  ListSignupInstagramAccountsDTOSchema,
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

// The login with Facebook: the accounts it reaches, then one of them as a
// device.
instagramRoutes.post(
  "/signup/accounts",
  credentialsRateLimit,
  validateRequest({ body: ListSignupInstagramAccountsDTOSchema }),
  asyncHandler(controller.listSignupAccounts.bind(controller)),
);

instagramRoutes.post(
  "/signup",
  credentialsRateLimit,
  validateRequest({ body: InstagramSignupDTOSchema }),
  asyncHandler(controller.signup.bind(controller)),
);

// Instagram's own login, for an account with no Facebook Page.
instagramRoutes.post(
  "/signup/instagram-login",
  credentialsRateLimit,
  validateRequest({ body: InstagramLoginSignupDTOSchema }),
  asyncHandler(controller.instagramLoginSignup.bind(controller)),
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

// Asks Meta now whether the token still reaches the account: nothing checks
// it by the clock.
instagramRoutes.post(
  "/devices/:id/health-check",
  credentialsRateLimit,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.checkHealth.bind(controller)),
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

export { instagramRoutes };
