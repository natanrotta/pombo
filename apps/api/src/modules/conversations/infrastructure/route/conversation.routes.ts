import { Router } from "express";
import { container } from "tsyringe";
import { z } from "zod";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import {
  DeleteChatMessageQuerySchema,
  ListChatPreviewsDTOSchema,
  ListChatMessagesDTOSchema,
  MarkChatReadDTOSchema,
  ReactChatMessageDTOSchema,
  SearchInboxMessagesDTOSchema,
  StartChatDTOSchema,
} from "@modules/conversations/application/dto/conversation.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { ConversationController } from "../controller/conversation.controller";
import { MediaController } from "../controller/media.controller";

const conversationRoutes = Router();
const controller = container.resolve(ConversationController);
const media = new MediaController();

// The reads are POSTs so that chat ids and names stay out of the URLs (see
// conversation.dto.ts).
const guard = authMiddleware();

conversationRoutes.post(
  "/chats/list",
  guard,
  validateRequest({ body: ListChatPreviewsDTOSchema }),
  asyncHandler(controller.listChats.bind(controller)),
);

conversationRoutes.get(
  "/chats/summary",
  guard,
  asyncHandler(controller.summary.bind(controller)),
);

conversationRoutes.post(
  "/chats/messages/search",
  guard,
  validateRequest({ body: SearchInboxMessagesDTOSchema }),
  asyncHandler(controller.searchMessages.bind(controller)),
);

conversationRoutes.post(
  "/chats",
  guard,
  validateRequest({ body: StartChatDTOSchema }),
  asyncHandler(controller.startChat.bind(controller)),
);

// After the static paths of `/chats`. Its id is no phone: it may be in the URL.
conversationRoutes.delete(
  "/chats/:id",
  guard,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.deleteChat.bind(controller)),
);

conversationRoutes.post(
  "/devices/:id/chats/messages",
  guard,
  validateRequest({ params: UuidParamSchema, body: ListChatMessagesDTOSchema }),
  asyncHandler(controller.listMessages.bind(controller)),
);

conversationRoutes.post(
  "/devices/:id/chats/read",
  guard,
  validateRequest({ params: UuidParamSchema, body: MarkChatReadDTOSchema }),
  asyncHandler(controller.markRead.bind(controller)),
);

const messageParams = UuidParamSchema.extend({ messageId: z.string().uuid() });

conversationRoutes.post(
  "/devices/:id/chats/messages/:messageId/reactions",
  guard,
  validateRequest({ params: messageParams, body: ReactChatMessageDTOSchema }),
  asyncHandler(controller.react.bind(controller)),
);

conversationRoutes.delete(
  "/devices/:id/chats/messages/:messageId",
  guard,
  validateRequest({
    params: messageParams,
    query: DeleteChatMessageQuerySchema,
  }),
  asyncHandler(controller.deleteMessage.bind(controller)),
);

// The file of a message, and the photo of a chat, of the session's account. A
// stored one redirects to a link of the storage that expires in minutes, so an
// <img> or <video> can point here.
conversationRoutes.get(
  "/media/avatars/:chatId",
  guard,
  validateRequest({ params: z.object({ chatId: z.string().uuid() }) }),
  asyncHandler(media.avatar.bind(media)),
);

conversationRoutes.get(
  "/media/:id",
  guard,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(media.read.bind(media)),
);

export { conversationRoutes };
