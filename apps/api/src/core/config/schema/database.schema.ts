import { z } from "zod";

export const databaseSchema = z.object({
  DATABASE_URL: z.string().min(1),
  // Connections of this process. Every process counts towards the limit of
  // Postgres (100 by default), and so does the connector.
  DATABASE_POOL_MAX: z.coerce.number().int().min(2).default(20),
});
