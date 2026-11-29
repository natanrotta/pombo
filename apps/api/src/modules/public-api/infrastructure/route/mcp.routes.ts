import { Router } from "express";
import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { asyncHandler } from "@core/http/middlewares";
import { apiTokenAuthMiddleware } from "../middleware/api-token-auth.middleware";
import { apiTokenRateLimit } from "../middleware/api-token-rate-limit.middleware";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { McpController } from "../controller/mcp.controller";
import { createWhatsAppMcpHandler } from "../provider/mcp-handler";

const mcpRoutes = Router();
const controller = new McpController(
  createWhatsAppMcpHandler(
    container.resolve<ILoggerProvider>(DI_TOKENS.LoggerProvider),
  ),
);

// The same credential and limit as `/api/v1`. Every method is authenticated: the
// handler itself answers 405 to the ones it does not serve.
mcpRoutes.use(apiTokenAuthMiddleware());
mcpRoutes.use(apiTokenRateLimit);
mcpRoutes.all("/", asyncHandler(controller.handle.bind(controller)));

export { mcpRoutes };
