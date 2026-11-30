import { z } from "zod";

/**
 * A `true`/`false` env flag. Env vars are strings — the transform is what
 * turns `WHATSAPP_ENABLED=true` into a boolean so call sites never compare
 * against the string.
 */
export const envFlag = () =>
  z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true");

/** An optional variable that a template may leave empty (`NAME=`): that is the
 *  same as not having it. */
export const optionalEnv = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );
