import { Router } from "express";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import {
  ListSignupNumbersDTOSchema,
  OfficialSignupDTOSchema,
  RegisterOfficialDeviceDTOSchema,
  UpdateOfficialCredentialsDTOSchema,
} from "@modules/whatsapp-official/application/dto/official-device.dto";
import {
  MarkOfficialChatReadDTOSchema,
  SendOfficialMessageDTOSchema,
} from "@modules/whatsapp-official/application/dto/official-message.dto";
import {
  ListAccountTemplatesQuerySchema,
  SyncAccountTemplatesDTOSchema,
} from "@modules/whatsapp-official/application/dto/template.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { credentialsRateLimit } from "@core/http/middlewares/meta-credentials-rate-limit.middleware";
import { OfficialController } from "../controller/official.controller";
import { templateSyncRateLimit } from "../middleware/template-sync-rate-limit.middleware";

const officialRoutes = Router();
const controller = new OfficialController();

officialRoutes.use(authMiddleware());

officialRoutes.get(
  "/setup",
  asyncHandler(controller.getSetup.bind(controller)),
);

officialRoutes.post(
  "/devices",
  credentialsRateLimit,
  validateRequest({ body: RegisterOfficialDeviceDTOSchema }),
  asyncHandler(controller.register.bind(controller)),
);

// The login with Facebook (embedded signup): the numbers it reaches, then one
// of them as a device.
officialRoutes.post(
  "/signup/numbers",
  credentialsRateLimit,
  validateRequest({ body: ListSignupNumbersDTOSchema }),
  asyncHandler(controller.listSignupNumbers.bind(controller)),
);

officialRoutes.post(
  "/signup",
  credentialsRateLimit,
  validateRequest({ body: OfficialSignupDTOSchema }),
  asyncHandler(controller.signup.bind(controller)),
);

officialRoutes.patch(
  "/devices/:id/credentials",
  credentialsRateLimit,
  validateRequest({
    params: UuidParamSchema,
    body: UpdateOfficialCredentialsDTOSchema,
  }),
  asyncHandler(controller.updateCredentials.bind(controller)),
);

// Asks Meta now how the number is: nothing checks it by the clock.
officialRoutes.post(
  "/devices/:id/health-check",
  credentialsRateLimit,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.checkHealth.bind(controller)),
);

officialRoutes.delete(
  "/devices/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.remove.bind(controller)),
);

officialRoutes.post(
  "/devices/:id/messages",
  validateRequest({
    params: UuidParamSchema,
    body: SendOfficialMessageDTOSchema,
  }),
  asyncHandler(controller.send.bind(controller)),
);

officialRoutes.post(
  "/devices/:id/chats/read",
  validateRequest({
    params: UuidParamSchema,
    body: MarkOfficialChatReadDTOSchema,
  }),
  asyncHandler(controller.markRead.bind(controller)),
);

officialRoutes.post(
  "/devices/:id/media",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.uploadMedia.bind(controller)),
);

officialRoutes.get(
  "/devices/:id/templates",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.listTemplates.bind(controller)),
);

officialRoutes.get(
  "/templates",
  validateRequest({ query: ListAccountTemplatesQuerySchema }),
  asyncHandler(controller.listAccountTemplates.bind(controller)),
);

officialRoutes.post(
  "/templates/sync",
  validateRequest({ body: SyncAccountTemplatesDTOSchema }),
  templateSyncRateLimit,
  asyncHandler(controller.syncAccountTemplates.bind(controller)),
);

export { officialRoutes };
