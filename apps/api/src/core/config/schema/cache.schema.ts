import { z } from "zod";

// Redis read-aside caches (pure optimization; fail-open).
export const cacheSchema = z.object({
  // TTL of the user cache (hot-read path). A backstop only: writes invalidate
  // the key immediately, so freshness does not depend on it.
  CACHE_ENTITY_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  // TTL of the API token lookup. Revoking evicts the entry, so this only bounds
  // how long a token outlives its revocation when that eviction failed (Redis
  // down). `.max(300)` keeps ops from stretching that window to hours.
  CACHE_API_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(300)
    .default(60),
});
