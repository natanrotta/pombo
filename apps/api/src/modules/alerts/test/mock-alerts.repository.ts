import type { IAlertsRepository } from "@modules/alerts/domain/repository/alerts-repository.interface";

/** The rules live in SQL (see the `.db.spec.ts`), so specs only script its
 *  answers. */
export const mockAlertsRepository = () => ({
  open: vi.fn<IAlertsRepository["open"]>().mockResolvedValue(undefined),
  resolve: vi.fn<IAlertsRepository["resolve"]>().mockResolvedValue(undefined),
  discard: vi.fn<IAlertsRepository["discard"]>().mockResolvedValue(undefined),
  claimDue: vi.fn<IAlertsRepository["claimDue"]>().mockResolvedValue([]),
  markTold: vi.fn<IAlertsRepository["markTold"]>().mockResolvedValue(undefined),
});
