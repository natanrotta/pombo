import type {
  IMediaUploadsRepository,
  MediaUpload,
} from "@modules/conversations/domain/repository/media-uploads-repository.interface";

type MockOf<T> = { [K in keyof T]: ReturnType<typeof vi.fn> };

export function mockMediaUploadsRepository(): MockOf<IMediaUploadsRepository> {
  return {
    create: vi
      .fn()
      .mockImplementation(
        async (upload: Omit<MediaUpload, "createdAt">, now: Date) => ({
          ...upload,
          createdAt: now,
        }),
      ),
    find: vi.fn().mockResolvedValue(null),
    usage: vi.fn().mockResolvedValue({ count: 0, bytes: 0 }),
    findInternal: vi.fn().mockResolvedValue(null),
    purgeInternal: vi.fn().mockResolvedValue(0),
  };
}

export const makeMediaUpload = (
  overrides: Partial<MediaUpload> = {},
): MediaUpload => ({
  id: "11111111-1111-4111-8111-111111111111",
  accountId: "account-1",
  storageKey: "uploads/account-1/11111111-1111-4111-8111-111111111111",
  mimeType: "image/jpeg",
  sizeBytes: 1024,
  fileName: "photo.jpg",
  createdAt: new Date("2026-12-02T10:00:00.000Z"),
  ...overrides,
});
