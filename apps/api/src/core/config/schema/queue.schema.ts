import { z } from "zod";

/** `name=4,other=8`: the concurrency of some queues, in each worker. */
const concurrencyOverrides = z
  .string()
  .default("")
  .transform((value, ctx) => {
    const overrides: Record<string, number> = {};
    for (const entry of value.split(",").map((part) => part.trim())) {
      if (entry === "") continue;
      const [name, limit] = entry.split("=");
      const concurrency = Number(limit);
      if (!name || !Number.isInteger(concurrency) || concurrency < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `"${entry}" is not like queue-name=4`,
        });
        return z.NEVER;
      }
      overrides[name] = concurrency;
    }
    return overrides;
  });

export const queueSchema = z.object({
  // What this process does: `web` answers requests, `worker` processes the
  // queues and the timers, and `all` does both.
  PROCESS_ROLE: z.enum(["all", "web", "worker"]).default("all"),
  QUEUE_CONCURRENCY: concurrencyOverrides,
  // The Redis of the queues. It must never evict a key (`noeviction`), so in
  // production it is not the one of the cache. Each one that is absent comes
  // from its REDIS_* equal.
  QUEUE_REDIS_HOST: z.string().min(1).optional(),
  QUEUE_REDIS_PORT: z.coerce.number().int().positive().optional(),
  QUEUE_REDIS_PASSWORD: z.string().optional(),
  QUEUE_REDIS_DB: z.coerce.number().optional(),
});
