import { HttpDevAuthRepository } from "@/modules/development/infrastructure/repositories/HttpDevAuthRepository";

/**
 * This module's own composition point. `core/di` ships to production and
 * nothing in here may (vite.config.ts fails the build if it does).
 */
export const devRepositories = {
  auth: new HttpDevAuthRepository(),
} as const;
