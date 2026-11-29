import { z } from "zod";

// Resend — optional (unset disables sending, fail-open).
export const mailSchema = z.object({
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("Pingo <no-reply@example.com>"),
  // Dev-only: reroute all outgoing mail to this address. Ignored in prod.
  MAIL_DEV_REDIRECT_TO: z.string().optional(),
  // Who operates this Pingo: gets an e-mail when a number is banned, drops and
  // does not come back, and so on. Blank turns it off.
  ALERT_EMAIL_TO: z
    .union([z.literal(""), z.string().trim().email()])
    .optional(),
  // How long a number must be disconnected before it is worth an e-mail.
  ALERT_DISCONNECTED_MINUTES: z.coerce.number().int().positive().default(5),
});

/** A deployed API must not look protected by alerts that can never be sent. */
export const refineMail = (
  cfg: Pick<
    z.infer<typeof mailSchema>,
    "ALERT_EMAIL_TO" | "RESEND_API_KEY" | "MAIL_FROM"
  > & { NODE_ENV: string },
  ctx: z.RefinementCtx,
): void => {
  if (["local", "test"].includes(cfg.NODE_ENV)) return;
  if (!cfg.ALERT_EMAIL_TO) return;
  for (const [path, isMissing] of [
    ["RESEND_API_KEY", !cfg.RESEND_API_KEY],
    // Resend refuses a sender whose domain is not verified.
    ["MAIL_FROM", /@example\.com>?$/.test(cfg.MAIL_FROM)],
  ] as const) {
    if (!isMissing) continue;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: `${path} is required when ALERT_EMAIL_TO is set`,
    });
  }
};
