import { z } from "zod";
import { envFlag, optionalEnv } from "./primitives";

/** 32 bytes in padded base64. */
const KEY = /^[A-Za-z0-9+/]{43}=$/;

/**
 * One Meta app serves the whole Pingo, for the official WhatsApp and for
 * Instagram: its secret signs every webhook, and every token has to come from
 * it. What belongs to a customer (the token and the ids) is in the database.
 */
export const officialSchema = z.object({
  WHATSAPP_OFFICIAL_ENABLED: envFlag(),
  INSTAGRAM_ENABLED: envFlag(),
  META_APP_ID: optionalEnv(z.string().regex(/^\d+$/)),
  META_APP_SECRET: optionalEnv(z.string().min(16)),
  // The configurations of "Facebook Login for Business" behind the buttons that
  // connect a number or an account in the dashboard: the only way to connect
  // one. Without it, that channel cannot be connected.
  META_WHATSAPP_SIGNUP_CONFIG_ID: optionalEnv(z.string().regex(/^\d+$/)),
  // What that configuration answers with. "code": one of system-user token
  // (the embedded signup, which needs a Tech Provider). "token": one of user
  // access token, 60 days, which reaches the accounts the person manages.
  META_WHATSAPP_SIGNUP_GRANT: z.enum(["code", "token"]).default("code"),
  META_INSTAGRAM_SIGNUP_CONFIG_ID: optionalEnv(z.string().regex(/^\d+$/)),
  // Any random text. Meta sends it back once, to prove who set the URL.
  META_WEBHOOK_VERIFY_TOKEN: optionalEnv(z.string().min(32)),
  // Seals the customers' tokens. It is not MESSAGE_ENCRYPTION_KEY on purpose:
  // each key opens only its own kind of secret.
  OFFICIAL_CREDENTIALS_KEY: optionalEnv(
    z
      .string()
      .regex(KEY, "OFFICIAL_CREDENTIALS_KEY must be 32 bytes in base64"),
  ),
  // Pinned: a new version can change what Meta answers. Read its changelog first.
  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default("v27.0"),
  // Only tests point it somewhere else.
  META_GRAPH_BASE_URL: z.string().url().default("https://graph.facebook.com"),
  // Where Meta reaches this API, for the URL to paste in its console.
  API_PUBLIC_URL: z.string().url().default("http://localhost:4444"),
});

const REQUIRED = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_WEBHOOK_VERIFY_TOKEN",
  "OFFICIAL_CREDENTIALS_KEY",
] as const;

const isTemplate = (value: string): boolean =>
  /^replace-with|[<>]/.test(value) || /^A+=$/.test(value);

/** Nothing official works without them, and the values of the templates are
 *  public: with those, anyone could forge a webhook or open a token. */
export const refineOfficial = (
  cfg: z.infer<typeof officialSchema> & { NODE_ENV: string },
  ctx: z.RefinementCtx,
): void => {
  if (!cfg.WHATSAPP_OFFICIAL_ENABLED && !cfg.INSTAGRAM_ENABLED) return;
  const isDeployed = !["local", "test"].includes(cfg.NODE_ENV);
  if (isDeployed && !cfg.META_GRAPH_BASE_URL.startsWith("https://")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["META_GRAPH_BASE_URL"],
      message: "META_GRAPH_BASE_URL must use https: it gets every token",
    });
  }
  for (const path of REQUIRED) {
    const value = cfg[path];
    if (value && !(isDeployed && isTemplate(value))) continue;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: value
        ? `${path} still has the value of the template`
        : `${path} is required when WHATSAPP_OFFICIAL_ENABLED or INSTAGRAM_ENABLED is true`,
    });
  }
};
