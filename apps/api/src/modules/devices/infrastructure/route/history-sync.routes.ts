import { Router } from "express";
import { container } from "tsyringe";
import {
  asyncHandler,
  authMiddleware,
  validateRequest,
} from "@core/http/middlewares";
import { ListHistorySyncsQuerySchema } from "@modules/devices/application/dto/history-sync.dto";
import { UuidParamSchema } from "@shared/dto/common.dto";
import { HistorySyncController } from "../controller/history-sync.controller";

/** Paths under /devices/:id and /history-syncs: mounted at the root. */
const historySyncRoutes = Router();
const controller = container.resolve(HistorySyncController);
const guard = authMiddleware();

historySyncRoutes.post(
  "/devices/:id/history-sync",
  guard,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.start.bind(controller)),
);

historySyncRoutes.get(
  "/history-syncs",
  guard,
  validateRequest({ query: ListHistorySyncsQuerySchema }),
  asyncHandler(controller.list.bind(controller)),
);

historySyncRoutes.post(
  "/history-syncs/:id/cancel",
  guard,
  validateRequest({ params: UuidParamSchema }),
  asyncHandler(controller.cancel.bind(controller)),
);

export { historySyncRoutes };
