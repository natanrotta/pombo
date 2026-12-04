import { Router } from "express";
import { container } from "tsyringe";
import { MessageController } from "../controller/message.controller";
import {
  validateRequest,
  asyncHandler,
  authMiddleware,
} from "@core/http/middlewares";
import { SendDeviceMessageDTOSchema } from "@modules/messaging/application/dto/message.dto";
import { z } from "zod";
import { UuidParamSchema } from "@shared/dto/common.dto";

const messageRoutes = Router();
const messageController = container.resolve(MessageController);

// Every messaging route requires an authenticated session (JWT).
messageRoutes.use(authMiddleware());

// The Idempotency-Key header is validated in the controller (validateRequest
// covers params/query/body only). 202 = queued, NOT delivered. Any channel.
messageRoutes.post(
  "/devices/:id/messages",
  validateRequest({
    params: UuidParamSchema,
    body: SendDeviceMessageDTOSchema,
  }),
  asyncHandler(messageController.send.bind(messageController)),
);

messageRoutes.get(
  "/devices/:id/messages/:messageId",
  validateRequest({
    params: UuidParamSchema.extend({ messageId: z.string().uuid() }),
  }),
  asyncHandler(messageController.getSent.bind(messageController)),
);

// A new send of one that failed. The Idempotency-Key is of the new send.
messageRoutes.post(
  "/devices/:id/messages/:messageId/resend",
  validateRequest({
    params: UuidParamSchema.extend({ messageId: z.string().uuid() }),
  }),
  asyncHandler(messageController.resend.bind(messageController)),
);

// One upload for every device of the account: no device in the path.
messageRoutes.post(
  "/media",
  asyncHandler(messageController.upload.bind(messageController)),
);

export { messageRoutes };
