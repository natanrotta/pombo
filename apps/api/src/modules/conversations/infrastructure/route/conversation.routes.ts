import { Router } from "express";
import { container } from "tsyringe";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import {
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  MarkChatReadDTOSchema,
} from "@modules/conversations/application/dto/conversation.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { ConversationController } from "../controller/conversation.controller";

const conversationRoutes = Router();
const controller = container.resolve(ConversationController);

// The reads are POSTs so that chat ids and names stay out of the URLs (see
// conversation.dto.ts).
const guard = authMiddleware();

conversationRoutes.post(
  "/devices/:id/chats/list",
  guard,
  validateRequest({ params: UuidParamSchema, body: ListChatsDTOSchema }),
  asyncHandler(controller.listChats.bind(controller)),
);

conversationRoutes.post(
  "/devices/:id/chats/messages",
  guard,
  validateRequest({ params: UuidParamSchema, body: ListMessagesDTOSchema }),
  asyncHandler(controller.listMessages.bind(controller)),
);

conversationRoutes.post(
  "/devices/:id/chats/read",
  guard,
  validateRequest({ params: UuidParamSchema, body: MarkChatReadDTOSchema }),
  asyncHandler(controller.markRead.bind(controller)),
);

conversationRoutes.get(
  "/devices/:id/chats/media/:messageId",
  guard,
  validateRequest({
    params: UuidParamSchema.extend({ messageId: z.string().uuid() }),
  }),
  asyncHandler(controller.downloadMedia.bind(controller)),
);

export { conversationRoutes };
