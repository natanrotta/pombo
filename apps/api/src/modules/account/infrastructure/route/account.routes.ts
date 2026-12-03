import { Router } from "express";
import { container } from "tsyringe";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { CreateApiTokenDTOSchema } from "@modules/account/application/dto/api-token.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { AccountController } from "../controller/account.controller";

const accountRoutes = Router();
const accountController = container.resolve(AccountController);

accountRoutes.use(authMiddleware());

accountRoutes.get(
  "/api-tokens",
  asyncHandler(accountController.listApiTokens.bind(accountController)),
);

accountRoutes.post(
  "/api-tokens",
  validateRequest({ body: CreateApiTokenDTOSchema }),
  asyncHandler(accountController.createApiToken.bind(accountController)),
);

accountRoutes.delete(
  "/api-tokens/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(accountController.revokeApiToken.bind(accountController)),
);

accountRoutes.get(
  "/api-usage",
  asyncHandler(accountController.getApiUsage.bind(accountController)),
);

export { accountRoutes };
