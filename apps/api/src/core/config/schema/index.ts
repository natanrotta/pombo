import { z } from "zod";
import { coreSchema } from "./core.schema";
import { databaseSchema } from "./database.schema";
import { redisSchema } from "./redis.schema";
import { queueSchema } from "./queue.schema";
import { authSchema } from "./auth.schema";
import { mailSchema, refineMail } from "./mail.schema";
import { storageSchema } from "./storage.schema";
import { observabilitySchema } from "./observability.schema";
import { rateLimitSchema } from "./rate-limit.schema";
import { whatsAppSchema, refineWhatsApp } from "./whatsapp.schema";
import { officialSchema, refineOfficial } from "./official.schema";
import { cacheSchema } from "./cache.schema";

/**
 * The env contract, one schema per concern, merged FLAT on purpose: `env.X`
 * keeps the SCREAMING_CASE name of the variable, the `AppConfig` port is
 * satisfied structurally, and `.env.example` documents every key (pinned by
 * `env-example.spec.ts`). Pure — no dotenv, no `process.env`, no exit — so
 * the real contract is what `env.spec.ts` tests.
 */
export const envObjectSchema = z.object({
  ...coreSchema.shape,
  ...databaseSchema.shape,
  ...redisSchema.shape,
  ...queueSchema.shape,
  ...authSchema.shape,
  ...mailSchema.shape,
  ...storageSchema.shape,
  ...observabilitySchema.shape,
  ...rateLimitSchema.shape,
  ...whatsAppSchema.shape,
  ...officialSchema.shape,
  ...cacheSchema.shape,
});

export const envSchema = envObjectSchema
  .superRefine(refineWhatsApp)
  .superRefine(refineOfficial)
  .superRefine(refineMail)
  // Fail closed: a deployed API must not even boot with the passwordless login
  // on. `test` is allowed because the unit tests load `.env.example`; the routes
  // themselves still need `local`.
  .refine(
    (env) =>
      !env.DEV_QUICK_LOGIN_ENABLED || ["local", "test"].includes(env.NODE_ENV),
    {
      path: ["DEV_QUICK_LOGIN_ENABLED"],
      message:
        "DEV_QUICK_LOGIN_ENABLED=true is only allowed with NODE_ENV=local",
    },
  );

export type Env = z.infer<typeof envSchema>;
