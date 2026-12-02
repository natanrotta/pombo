import rateLimit from "express-rate-limit";
import { createRateLimitStore } from "@core/http/middlewares/rate-limit-store";
import { ErrorCodes } from "@shared/error";
import { i18n } from "@shared/i18n";

/**
 * Checking a token uses the limits of our Meta app, which every account shares:
 * one of them must not be able to spend them all. Keyed by account, so it has to
 * come after `authMiddleware`.
 */
export const credentialsRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  // Shared by WhatsApp and Instagram: they use the same Meta app.
  store: createRateLimitStore("meta-credentials"),
  passOnStoreError: true,
  keyGenerator: (req) => req.auth.accountId,
  handler: (req, res) => {
    const message = i18n.t(`errors:${ErrorCodes.RATE_LIMIT}`, {
      lng: req.locale || "pt-BR",
    });
    res.status(429).json({
      ok: false,
      error: { message, code: ErrorCodes.RATE_LIMIT },
    });
  },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, keyGeneratorIpFallback: false },
});
