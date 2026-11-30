import type { DevUserListItemDTO } from "@pingo/shared-types";

/**
 * Local quick login only. It reads users ACROSS accounts, which
 * `IUserRepository` forbids on purpose (BASELINE R1), so it stays a separate
 * port that nothing but the local-only `/dev` routes may use.
 */
export interface IDevUserRepository {
  /** Active, non-deleted users, oldest first (the seeded user leads). */
  listActive(): Promise<DevUserListItemDTO[]>;
}
