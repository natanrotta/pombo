import { type RequestHandler, Router } from "express";
import type { z } from "zod";
import type { ApiTokenScope } from "@pingo/shared-types";
import { asyncHandler, validateRequest } from "@core/http/middlewares";
import {
  ImportContactsDTOSchema,
  ListContactsDTOSchema,
  TagContactsDTOSchema,
} from "@modules/contacts/application/dto/contact.dto";
import { ListChatsDTOSchema } from "@modules/conversations/application/dto/conversation.dto";
import { GetUpdatesQuerySchema } from "@modules/events/application/dto/device-updates.dto";
import {
  ListInstagramInteractionsDTOSchema,
  ReplyInstagramInteractionDTOSchema,
} from "@modules/instagram/application/dto/instagram.dto";
import {
  DeleteMessageQuerySchema,
  ListChatMessagesPublicDTOSchema,
  MarkChatReadPublicDTOSchema,
  PublicDeviceIdParamSchema,
  PublicInteractionParamSchema,
  PublicMessageParamSchema,
  ReactPublicDTOSchema,
  SearchMessagesPublicDTOSchema,
  SendPublicMessageDTOSchema,
} from "@modules/public-api/application/dto/public-message.dto";
import { PublicApiController } from "../controller/public-api.controller";
import { PublicContactsController } from "../controller/public-contacts.controller";
import { PublicInteractionController } from "../controller/public-interaction.controller";
import { PublicMediaController } from "../controller/public-media.controller";
import {
  apiTokenAuthMiddleware,
  requireApiScope,
} from "../middleware/api-token-auth.middleware";
import { apiTokenRateLimit } from "../middleware/api-token-rate-limit.middleware";
import {
  type ChannelFeature,
  requireDevice,
} from "../middleware/require-device.middleware";

const publicApiRoutes = Router();
const api = new PublicApiController();
const interactions = new PublicInteractionController();
const media = new PublicMediaController();
const contacts = new PublicContactsController();

// Every route: authenticate the token, limit its rate, then check the scope and
// the device. (No cookies here, so no CSRF: see app.ts.)
publicApiRoutes.use(apiTokenAuthMiddleware());
publicApiRoutes.use(apiTokenRateLimit);

interface DeviceRoute {
  method: "get" | "post" | "delete";
  path: string;
  scope: ApiTokenScope;
  params?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  /** Refused, before anything runs, on a channel without it. */
  feature?: ChannelFeature;
  handler: RequestHandler;
}

/** A route of one device: any type, unless it needs a feature. */
const device = ({
  method,
  path,
  scope,
  params = PublicDeviceIdParamSchema,
  body,
  query,
  feature,
  handler,
}: DeviceRoute): void => {
  publicApiRoutes[method](
    `/devices/:deviceId${path}`,
    validateRequest({ params, body, query }),
    requireApiScope(scope),
    requireDevice(feature),
    handler,
  );
};

// The account's contacts: no device, whatever device the token has. The
// scope first: a token without it learns nothing of the body's shape.
publicApiRoutes.post(
  "/contacts/import",
  requireApiScope("contacts"),
  validateRequest({ body: ImportContactsDTOSchema }),
  asyncHandler(contacts.import.bind(contacts)),
);
publicApiRoutes.post(
  "/contacts/list",
  requireApiScope("contacts"),
  validateRequest({ body: ListContactsDTOSchema }),
  asyncHandler(contacts.list.bind(contacts)),
);
publicApiRoutes.post(
  "/contacts/tag",
  requireApiScope("contacts"),
  validateRequest({ body: TagContactsDTOSchema }),
  asyncHandler(contacts.tag.bind(contacts)),
);
publicApiRoutes.get(
  "/tags",
  requireApiScope("contacts"),
  asyncHandler(contacts.listTags.bind(contacts)),
);

publicApiRoutes.get(
  "/devices",
  requireApiScope("read"),
  asyncHandler(api.listDevices.bind(api)),
);

device({
  method: "get",
  path: "/updates",
  scope: "read",
  query: GetUpdatesQuerySchema,
  handler: asyncHandler(api.getUpdates.bind(api)),
});

// Reads are POSTs so that chat ids (a jid can hold a phone number) and
// searches stay out of the URLs.
device({
  method: "post",
  path: "/chats/list",
  scope: "read",
  body: ListChatsDTOSchema,
  handler: asyncHandler(api.listChats.bind(api)),
});
device({
  method: "post",
  path: "/chats/messages",
  scope: "read",
  body: ListChatMessagesPublicDTOSchema,
  handler: asyncHandler(api.listMessages.bind(api)),
});
device({
  method: "post",
  path: "/chats/search",
  scope: "read",
  body: SearchMessagesPublicDTOSchema,
  handler: asyncHandler(api.searchMessages.bind(api)),
});
// The other side sees the ticks: that is an action, not a read.
device({
  method: "post",
  path: "/chats/read",
  scope: "send",
  body: MarkChatReadPublicDTOSchema,
  feature: "markRead",
  handler: asyncHandler(api.markRead.bind(api)),
});

// 202 = queued, NOT delivered. The Idempotency-Key header is optional.
device({
  method: "post",
  path: "/messages",
  scope: "send",
  body: SendPublicMessageDTOSchema,
  handler: asyncHandler(api.send.bind(api)),
});
device({
  method: "get",
  path: "/messages/:messageId",
  scope: "read",
  params: PublicMessageParamSchema,
  handler: asyncHandler(api.getMessage.bind(api)),
});
device({
  method: "delete",
  path: "/messages/:messageId",
  scope: "send",
  params: PublicMessageParamSchema,
  query: DeleteMessageQuerySchema,
  handler: asyncHandler(api.deleteMessage.bind(api)),
});
// A new send of one that failed: nothing sends it again by itself.
device({
  method: "post",
  path: "/messages/:messageId/resend",
  scope: "send",
  params: PublicMessageParamSchema,
  handler: asyncHandler(api.resend.bind(api)),
});
device({
  method: "post",
  path: "/messages/:messageId/reactions",
  scope: "send",
  params: PublicMessageParamSchema,
  body: ReactPublicDTOSchema,
  feature: "react",
  handler: asyncHandler(api.react.bind(api)),
});
device({
  method: "get",
  path: "/messages/:messageId/media",
  scope: "read",
  params: PublicMessageParamSchema,
  handler: asyncHandler(api.downloadMedia.bind(api)),
});

device({
  method: "get",
  path: "/templates",
  scope: "read",
  feature: "templates",
  handler: asyncHandler(api.listTemplates.bind(api)),
});

// The device comes from the path: a token reaches only its own.
device({
  method: "post",
  path: "/interactions/list",
  scope: "read",
  body: ListInstagramInteractionsDTOSchema.omit({ deviceId: true }),
  feature: "comments",
  handler: asyncHandler(interactions.list.bind(interactions)),
});
device({
  method: "get",
  path: "/interactions/:interactionId",
  scope: "read",
  params: PublicInteractionParamSchema,
  feature: "comments",
  handler: asyncHandler(interactions.get.bind(interactions)),
});
device({
  method: "post",
  path: "/interactions/:interactionId/reply",
  scope: "send",
  params: PublicInteractionParamSchema,
  body: ReplyInstagramInteractionDTOSchema,
  feature: "comments",
  handler: asyncHandler(interactions.reply.bind(interactions)),
});

// One upload for every channel of the account: no device in the path.
publicApiRoutes.post(
  "/media",
  requireApiScope("send"),
  asyncHandler(media.upload.bind(media)),
);

export { publicApiRoutes };
