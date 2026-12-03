import { Router } from "express";
import { asyncHandler, authMiddleware } from "@core/http/middlewares";
import { LiveEventsController } from "@modules/events/infrastructure/controller/live-events.controller";

export const liveEventsRoutes = Router();
const controller = new LiveEventsController();

// The browser's EventSource sends the session cookie of the dashboard.
liveEventsRoutes.get(
  "/live",
  authMiddleware(),
  asyncHandler(async (req, res) => controller.stream(req, res)),
);
