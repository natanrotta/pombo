import { z } from "zod";

/** A longer wait would meet the timeouts of proxies and MCP clients. */
export const MAX_WAIT_SECONDS = 20;

export const GetUpdatesQuerySchema = z.object({
  cursor: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  waitSeconds: z.coerce.number().int().min(0).max(MAX_WAIT_SECONDS).default(0),
});

export type GetUpdatesQuery = z.infer<typeof GetUpdatesQuerySchema>;
