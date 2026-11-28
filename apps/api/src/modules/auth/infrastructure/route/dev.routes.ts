import { Router } from "express";
import { container } from "tsyringe";
import { asyncHandler, validateRequest } from "@core/http/middlewares";
import { DevImpersonateDTOSchema } from "@modules/auth/application/dto/dev-login.dto";
import { DevController } from "../controller/dev.controller";
import { localOnlyMiddleware } from "../middleware/local-only.middleware";

const devRoutes = Router();
const devController = container.resolve(DevController);

devRoutes.use(localOnlyMiddleware);

devRoutes.get(
  "/users",
  asyncHandler(devController.listUsers.bind(devController)),
);

devRoutes.post(
  "/impersonate",
  validateRequest({ body: DevImpersonateDTOSchema }),
  asyncHandler(devController.impersonate.bind(devController)),
);

export { devRoutes };
