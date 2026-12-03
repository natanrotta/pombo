import type { Request, RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { createRateLimitStore } from "@core/http/middlewares/rate-limit-store";
import { ErrorCodes } from "@shared/error";
import { i18n } from "@shared/i18n";

const limit = (
  prefix: string,
  max: number,
  keyGenerator: (req: Request) => string,
): RequestHandler =>
  rateLimit({
    windowMs: 60 * 1000,
    max,
    store: createRateLimitStore(prefix),
    // Fail-open, like every other limiter: with Redis down, a person can still
    // test, and the sender's guard and timeout still hold every request.
    passOnStoreError: true,
    keyGenerator,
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

/**
 * "Testar" makes the server POST to an address the customer typed: an account
 * must not turn it into a stream of requests at somebody else's server. A few a
 * minute is plenty for a person trying each hook: 10 per account, and 5 per
 * device, so one device cannot use them all on one address. Keyed by the
 * session, so it comes after `authMiddleware`, and after the validation of the
 * request, so a refused one spends nothing.
 */
export const webhookTestRateLimit: RequestHandler[] = [
  limit("webhook-test", 10, (req) => req.auth.accountId),
  limit(
    "webhook-test-device",
    5,
    (req) => `${req.auth.accountId}:${String(req.params["id"])}`,
  ),
];
