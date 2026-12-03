import rateLimit from "express-rate-limit";
import { createRateLimitStore } from "@core/http/middlewares/rate-limit-store";
import { ErrorCodes } from "@shared/error";
import { i18n } from "@shared/i18n";

/**
 * "Sincronizar" pages through Meta's templates with the limits of our Meta app,
 * which every account shares, and the import already runs by itself every few
 * hours: a person needs it a few times, not a stream. Keyed by account, so it
 * comes after `authMiddleware`, and after the validation of the request, so a
 * refused one spends nothing.
 */
export const templateSyncRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  store: createRateLimitStore("template-sync"),
  // Fail-open, like every other limiter: a sync that is running is reused, so a
  // burst still starts one import per WABA at most.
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
