import { Router } from "express";
import { container } from "tsyringe";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import {
  CreateTagDTOSchema,
  UpdateTagDTOSchema,
} from "@modules/contacts/application/dto/tag.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { TagsController } from "../controller/tags.controller";

const tagRoutes = Router();
const controller = container.resolve(TagsController);

tagRoutes.use(authMiddleware());

tagRoutes.get("/", asyncHandler(controller.list.bind(controller)));

tagRoutes.post(
  "/",
  validateRequest({ body: CreateTagDTOSchema }),
  asyncHandler(controller.create.bind(controller)),
);

tagRoutes.patch(
  "/:id",
  validateRequest({ params: UuidParamSchema, body: UpdateTagDTOSchema }),
  asyncHandler(controller.update.bind(controller)),
);

tagRoutes.delete(
  "/:id",
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.delete.bind(controller)),
);

export { tagRoutes };
