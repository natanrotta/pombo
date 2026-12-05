import { Router } from "express";
import { env } from "@core/config";
import { authRoutes } from "@modules/auth/infrastructure/route/auth.routes";
import { devRoutes } from "@modules/auth/infrastructure/route/dev.routes";
import { accountRoutes } from "@modules/account/infrastructure/route/account.routes";
import { contactRoutes } from "@modules/contacts/infrastructure/route/contacts.routes";
import { tagRoutes } from "@modules/contacts/infrastructure/route/tags.routes";
import { deviceRoutes } from "@modules/devices/infrastructure/route/device.routes";
import { historySyncRoutes } from "@modules/devices/infrastructure/route/history-sync.routes";
import { conversationRoutes } from "@modules/conversations/infrastructure/route/conversation.routes";
import { webhookDeliveryRoutes } from "@modules/webhooks/infrastructure/route/webhook-delivery.routes";
import { officialRoutes } from "@modules/whatsapp-official/infrastructure/route/official.routes";
import { instagramRoutes } from "@modules/instagram/infrastructure/route/instagram.routes";
import { messageRoutes } from "@modules/messaging/infrastructure/route/message.routes";
import { liveEventsRoutes } from "@modules/events/infrastructure/route/live-events.routes";
import { getGatewayHealth } from "@modules/devices/infrastructure/health/gateway-health";
import { userRateLimit } from "../middlewares";
import { logger } from "../logger";
import { container, DI_TOKENS } from "@core/container";

const router = Router();

// Resolved once from the container. The CI stamps APP_VERSION (the git sha)
// into the image; the deploy workflow reads this back to confirm the expected
// version actually went live ("unknown" when built outside the CI).
const apiVersion = container.resolve<string>(DI_TOKENS.ApiVersion);

// Unauthenticated health probe. Reflects PROCESS health: 200 whenever the API
// is serving. The gateway block (when WhatsApp is on) reports how many devices
// are connected as INFORMATION: a disconnected one does NOT flip this to 503.
// Container liveness is the separate always-200 `/healthz`.
router.get("/health", async (_req, res) => {
  const gateway = await getGatewayHealth();
  return res.status(200).json({
    ok: true,
    version: apiVersion,
    uptimeSeconds: Math.round(process.uptime()),
    ...(gateway ? { gateway } : {}),
  });
});

router.use("/auth", authRoutes);

// Passwordless local login. Both conditions are required: NODE_ENV defaults to
// "local", so relying on it alone would fail open on a misconfigured host.
if (env.NODE_ENV === "local" && env.DEV_QUICK_LOGIN_ENABLED) {
  router.use("/dev", devRoutes);
  logger.warn(
    "[DEV] Quick login enabled: GET /api/dev/users, POST /api/dev/impersonate",
  );
}

router.use(userRateLimit);

// Account settings (API-token generation) — auth-guarded inside account.routes.
router.use("/account", accountRoutes);
router.use("/contacts", contactRoutes);
router.use("/tags", tagRoutes);

// WhatsApp. Every router guards its own routes with the session. The last four
// hold paths under both /devices/:id and elsewhere, so they mount at the root.
router.use("/events", liveEventsRoutes);
router.use("/devices", deviceRoutes);
router.use("/official", officialRoutes);
router.use("/instagram", instagramRoutes);
router.use(conversationRoutes);
router.use(webhookDeliveryRoutes);
router.use(historySyncRoutes);
// Last: its guard applies to every path that reaches it.
router.use(messageRoutes);

export { router };
