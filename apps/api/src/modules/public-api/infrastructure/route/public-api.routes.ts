import { type RequestHandler, Router } from "express";
import { container } from "tsyringe";
import type { z } from "zod";
import type { ApiTokenScope } from "@pingo/shared-types";
import { validateRequest, asyncHandler } from "@core/http/middlewares";
import {
  ListChatMessagesDTOSchema,
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  MarkChatReadDTOSchema,
  SearchMessagesDTOSchema,
} from "@modules/conversations/application/dto/conversation.dto";
import { GetUpdatesQuerySchema } from "@modules/events/application/dto/device-updates.dto";
import {
  PublicDeviceIdParamSchema,
  PublicMediaParamSchema,
  SendAudioPublicDTOSchema,
  SendChatPublicDTOSchema,
  SendDocumentPublicDTOSchema,
  SendImagePublicDTOSchema,
  SendTextPublicDTOSchema,
  SendVideoPublicDTOSchema,
} from "@modules/public-api/application/dto/public-message.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import {
  MarkOfficialChatReadDTOSchema,
  SendOfficialMessageDTOSchema,
} from "@modules/whatsapp-official/application/dto/official-message.dto";
import { PublicOfficialController } from "../controller/public-official.controller";
import { PublicInstagramController } from "../controller/public-instagram.controller";
import {
  HideInstagramInteractionDTOSchema,
  ListInstagramInteractionsDTOSchema,
  MarkInstagramChatReadDTOSchema,
  ReplyInstagramInteractionDTOSchema,
  SendInstagramMessageDTOSchema,
} from "@modules/instagram/application/dto/instagram.dto";
import { PublicApiController } from "../controller/public-api.controller";
import {
  apiTokenAuthMiddleware,
  requireApiScope,
} from "../middleware/api-token-auth.middleware";
import { apiTokenRateLimit } from "../middleware/api-token-rate-limit.middleware";

const publicApiRoutes = Router();
const controller = container.resolve(PublicApiController);

// Every route: authenticate the token, limit its rate, then check the scope and
// the device. (No cookies here, so no CSRF: see app.ts.)
publicApiRoutes.use(apiTokenAuthMiddleware());
publicApiRoutes.use(apiTokenRateLimit);

publicApiRoutes.get(
  "/devices",
  requireApiScope("read"),
  asyncHandler(controller.listDevices.bind(controller)),
);

publicApiRoutes.get(
  "/devices/:deviceId/updates",
  validateRequest({
    params: PublicDeviceIdParamSchema,
    query: GetUpdatesQuerySchema,
  }),
  requireApiScope("read"),
  asyncHandler(controller.getUpdates.bind(controller)),
);

// These reads are POSTs so that chat ids (which can contain a phone number) and
// searches stay out of the URLs.
const read = (
  path: string,
  body: z.ZodTypeAny,
  handler: RequestHandler,
): void => {
  publicApiRoutes.post(
    `/devices/:deviceId/chats/${path}`,
    validateRequest({ params: PublicDeviceIdParamSchema, body }),
    requireApiScope("read"),
    handler,
  );
};
read(
  "list",
  ListChatsDTOSchema,
  asyncHandler(controller.listChats.bind(controller)),
);
read(
  "messages",
  ListMessagesDTOSchema,
  asyncHandler(controller.listMessages.bind(controller)),
);
read(
  "search",
  SearchMessagesDTOSchema,
  asyncHandler(controller.searchMessages.bind(controller)),
);

publicApiRoutes.get(
  "/devices/:deviceId/chats/media/:messageId",
  validateRequest({ params: PublicMediaParamSchema }),
  requireApiScope("read"),
  asyncHandler(controller.downloadMedia.bind(controller)),
);

// The other side sees the ticks: that is an action, not a read.
publicApiRoutes.post(
  "/devices/:deviceId/chats/read",
  validateRequest({
    params: PublicDeviceIdParamSchema,
    body: MarkChatReadDTOSchema,
  }),
  requireApiScope("send"),
  asyncHandler(controller.markRead.bind(controller)),
);

publicApiRoutes.get(
  "/messages/:id",
  validateRequest({ params: UuidParamSchema }),
  requireApiScope("read"),
  asyncHandler(controller.getMessageStatus.bind(controller)),
);

// 202 = queued, NOT delivered. The Idempotency-Key header is optional.
const send = (
  path: string,
  body: z.ZodTypeAny,
  handler: RequestHandler,
): void => {
  publicApiRoutes.post(
    `/devices/:deviceId/${path}`,
    validateRequest({ params: PublicDeviceIdParamSchema, body }),
    requireApiScope("send"),
    handler,
  );
};
send(
  "send-text",
  SendTextPublicDTOSchema,
  asyncHandler(controller.sendText.bind(controller)),
);
send(
  "send-chat",
  SendChatPublicDTOSchema,
  asyncHandler(controller.sendToChat.bind(controller)),
);
send(
  "send-image",
  SendImagePublicDTOSchema,
  asyncHandler(controller.sendImage),
);
send(
  "send-audio",
  SendAudioPublicDTOSchema,
  asyncHandler(controller.sendAudio),
);
send(
  "send-video",
  SendVideoPublicDTOSchema,
  asyncHandler(controller.sendVideo),
);
send(
  "send-document",
  SendDocumentPublicDTOSchema,
  asyncHandler(controller.sendDocument),
);

// The official devices. Nothing above works with them, and the other way round.
const official = new PublicOfficialController();
const officialRoute = (
  path: string,
  scope: ApiTokenScope,
  body: z.ZodTypeAny,
  handler: RequestHandler,
): void => {
  publicApiRoutes.post(
    `/official/devices/:deviceId/${path}`,
    validateRequest({ params: PublicDeviceIdParamSchema, body }),
    requireApiScope(scope),
    handler,
  );
};
officialRoute(
  "chats/list",
  "read",
  ListChatsDTOSchema,
  asyncHandler(official.listChats.bind(official)),
);
officialRoute(
  "chats/messages",
  "read",
  ListChatMessagesDTOSchema,
  asyncHandler(official.listMessages.bind(official)),
);
officialRoute(
  "chats/read",
  "send",
  MarkOfficialChatReadDTOSchema,
  asyncHandler(official.markRead.bind(official)),
);
officialRoute(
  "messages",
  "send",
  SendOfficialMessageDTOSchema,
  asyncHandler(official.send.bind(official)),
);
publicApiRoutes.post(
  "/official/devices/:deviceId/media",
  validateRequest({ params: PublicDeviceIdParamSchema }),
  requireApiScope("send"),
  asyncHandler(official.uploadMedia.bind(official)),
);
publicApiRoutes.get(
  "/official/devices/:deviceId/media/:messageId",
  validateRequest({ params: PublicMediaParamSchema }),
  requireApiScope("read"),
  asyncHandler(official.downloadMedia.bind(official)),
);
publicApiRoutes.get(
  "/official/devices/:deviceId/templates",
  validateRequest({ params: PublicDeviceIdParamSchema }),
  requireApiScope("read"),
  asyncHandler(official.listTemplates.bind(official)),
);
publicApiRoutes.get(
  "/official/messages/:id",
  validateRequest({ params: UuidParamSchema }),
  requireApiScope("read"),
  asyncHandler(official.getMessage.bind(official)),
);

// The Instagram devices. As the official ones, nothing above works with them.
const instagram = new PublicInstagramController();
const instagramRoute = (
  path: string,
  scope: ApiTokenScope,
  body: z.ZodTypeAny,
  handler: RequestHandler,
): void => {
  publicApiRoutes.post(
    `/instagram/devices/:deviceId/${path}`,
    validateRequest({ params: PublicDeviceIdParamSchema, body }),
    requireApiScope(scope),
    handler,
  );
};
const interactionParams = PublicDeviceIdParamSchema.extend({
  interactionId: UuidParamSchema.shape.id,
});
instagramRoute(
  "chats/list",
  "read",
  ListChatsDTOSchema,
  asyncHandler(instagram.listChats.bind(instagram)),
);
instagramRoute(
  "chats/messages",
  "read",
  ListChatMessagesDTOSchema,
  asyncHandler(instagram.listMessages.bind(instagram)),
);
instagramRoute(
  "chats/read",
  "send",
  MarkInstagramChatReadDTOSchema,
  asyncHandler(instagram.markRead.bind(instagram)),
);
instagramRoute(
  "messages",
  "send",
  SendInstagramMessageDTOSchema,
  asyncHandler(instagram.send.bind(instagram)),
);
// The device comes from the path: a token reaches only its own.
instagramRoute(
  "interactions/list",
  "read",
  ListInstagramInteractionsDTOSchema.omit({ deviceId: true }),
  asyncHandler(instagram.listInteractions.bind(instagram)),
);
publicApiRoutes.get(
  "/instagram/devices/:deviceId/interactions/:interactionId",
  validateRequest({ params: interactionParams }),
  requireApiScope("read"),
  asyncHandler(instagram.getInteraction.bind(instagram)),
);
publicApiRoutes.post(
  "/instagram/devices/:deviceId/interactions/:interactionId/reply",
  validateRequest({
    params: interactionParams,
    body: ReplyInstagramInteractionDTOSchema,
  }),
  requireApiScope("send"),
  asyncHandler(instagram.reply.bind(instagram)),
);
publicApiRoutes.post(
  "/instagram/devices/:deviceId/interactions/:interactionId/hide",
  validateRequest({
    params: interactionParams,
    body: HideInstagramInteractionDTOSchema,
  }),
  requireApiScope("send"),
  asyncHandler(instagram.hide.bind(instagram)),
);
publicApiRoutes.post(
  "/instagram/devices/:deviceId/media",
  validateRequest({ params: PublicDeviceIdParamSchema }),
  requireApiScope("send"),
  asyncHandler(instagram.uploadMedia.bind(instagram)),
);
publicApiRoutes.get(
  "/instagram/devices/:deviceId/media/:messageId",
  validateRequest({ params: PublicMediaParamSchema }),
  requireApiScope("read"),
  asyncHandler(instagram.downloadMedia.bind(instagram)),
);
publicApiRoutes.get(
  "/instagram/messages/:id",
  validateRequest({ params: UuidParamSchema }),
  requireApiScope("read"),
  asyncHandler(instagram.getMessage.bind(instagram)),
);

export { publicApiRoutes };
