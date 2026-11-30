import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";

/** What it keeps depends on SQL, so specs only script its answers. */
export const mockDeadLettersRepository = () => ({
  record: vi.fn<IDeadLettersRepository["record"]>(),
  list: vi.fn<IDeadLettersRepository["list"]>().mockResolvedValue([]),
  countOpen: vi.fn<IDeadLettersRepository["countOpen"]>().mockResolvedValue({}),
  requestRedrive: vi.fn<IDeadLettersRepository["requestRedrive"]>(),
  listRedriveRequests: vi
    .fn<IDeadLettersRepository["listRedriveRequests"]>()
    .mockResolvedValue([]),
  markRedriven: vi.fn<IDeadLettersRepository["markRedriven"]>(),
  listUnsettled: vi
    .fn<IDeadLettersRepository["listUnsettled"]>()
    .mockResolvedValue([]),
  resolve: vi.fn<IDeadLettersRepository["resolve"]>(),
  discard: vi.fn<IDeadLettersRepository["discard"]>(),
  purge: vi.fn<IDeadLettersRepository["purge"]>(),
});
