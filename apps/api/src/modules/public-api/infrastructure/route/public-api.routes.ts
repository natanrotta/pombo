import { type RequestHandler, Router } from "express";
import { container } from "tsyringe";
import type { z } from "zod";
import { validateRequest, asyncHandler } from "@core/http/middlewares";
import {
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

export { publicApiRoutes };
