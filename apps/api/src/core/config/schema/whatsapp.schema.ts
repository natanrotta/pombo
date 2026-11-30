import { z } from "zod";
import { envFlag } from "./primitives";

const positiveInt = (defaultValue: number) =>
  z.coerce.number().int().positive().default(defaultValue);

/** 32 bytes in padded base64. */
const ENCRYPTION_KEY = /^[A-Za-z0-9+/]{43}=$/;

/** The values of the `.env` templates, which are public. */
const isTemplateKey = (key: string): boolean => /^A+=$/.test(key);
const isTemplateToken = (token: string): boolean =>
  /^replace-with|[<>]/.test(token);

export const whatsAppSchema = z.object({
  // When false (default) the API never calls the connector: every endpoint
  // answers, and session operations return WA_GATEWAY_DISABLED.
  WHATSAPP_ENABLED: envFlag(),
  // The private API of apps/connector. Never a public address.
  CONNECTOR_URL: z.string().url().default("http://127.0.0.1:4455"),
  CONNECTOR_TOKEN: z.string().min(32).optional(),
  // Seals the receivers' webhook secrets and fingerprints the sends. Changing it
  // makes those secrets unreadable, and a retry of an earlier send a conflict.
  // The messages are NOT encrypted.
  MESSAGE_ENCRYPTION_KEY: z
    .string()
    .regex(ENCRYPTION_KEY, "MESSAGE_ENCRYPTION_KEY must be 32 bytes in base64"),
  // Messages, events and deliveries older than this are purged. Below 3 days,
  // WhatsApp's own resend requests could no longer be answered.
  MESSAGE_RETENTION_DAYS: z.coerce.number().int().min(3).default(7),
  // A message not sent within this time fails instead of arriving late.
  OUTBOX_TTL_HOURS: positiveInt(24),
  // How many people who never wrote to a number it may message per day. It is
  // the main protection against a ban; 0 allows replies only.
  FIRST_CONTACTS_PER_DAY: z.coerce.number().int().nonnegative().default(5),
  // How long a drop is held back before it becomes a webhook.
  DISCONNECT_DEBOUNCE_MS: z.coerce.number().int().nonnegative().default(30000),
  // Webhook delivery: signed, retried with exponential backoff (capped at 1 h),
  // then kept as dead until resent by hand.
  WEBHOOK_TIMEOUT_MS: positiveInt(5000),
  WEBHOOK_MAX_ATTEMPTS: positiveInt(8),
  WEBHOOK_RETRY_BASE_DELAY_MS: positiveInt(10000),
});

/**
 * The connector's token guards every paired number, so it has no default. And a
 * deployed API must not boot with the public values of the templates: with them,
 * anyone could open what is sealed, or use the connector.
 */
export const refineWhatsApp = (
  cfg: Pick<
    z.infer<typeof whatsAppSchema>,
    "WHATSAPP_ENABLED" | "CONNECTOR_TOKEN" | "MESSAGE_ENCRYPTION_KEY"
  > & { NODE_ENV: string },
  ctx: z.RefinementCtx,
): void => {
  if (!["local", "test"].includes(cfg.NODE_ENV)) {
    for (const [path, isTemplate] of [
      ["MESSAGE_ENCRYPTION_KEY", isTemplateKey(cfg.MESSAGE_ENCRYPTION_KEY)],
      ["CONNECTOR_TOKEN", isTemplateToken(cfg.CONNECTOR_TOKEN ?? "")],
    ] as const) {
      if (!isTemplate) continue;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [path],
        message: `${path} still has the value of the template`,
      });
    }
  }
  if (cfg.WHATSAPP_ENABLED && !cfg.CONNECTOR_TOKEN) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["CONNECTOR_TOKEN"],
      message: "CONNECTOR_TOKEN is required when WHATSAPP_ENABLED=true",
    });
  }
};
