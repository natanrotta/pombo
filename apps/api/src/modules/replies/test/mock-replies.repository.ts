import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";

/** The rules live in SQL (see the `.db.spec.ts`), so specs only script its
 *  answers. */
export const mockRepliesRepository = () => ({
  listWaiting: vi
    .fn<IRepliesRepository["listWaiting"]>()
    .mockResolvedValue({ chats: [], hasMore: false }),
  dismiss: vi.fn<IRepliesRepository["dismiss"]>().mockResolvedValue(0),
  announce: vi.fn<IRepliesRepository["announce"]>().mockResolvedValue(false),
  purge: vi.fn<IRepliesRepository["purge"]>().mockResolvedValue(0),
});
