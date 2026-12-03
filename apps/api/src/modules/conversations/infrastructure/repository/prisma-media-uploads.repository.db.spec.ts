import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaMediaUploadsRepository } from "./prisma-media-uploads.repository";

describe.skipIf(noTestDatabase)("PrismaMediaUploadsRepository", () => {
  const sut = new PrismaMediaUploadsRepository();
  let device: SeededDevice;

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(async () => {
    const keys = await prisma.stored_file_deletion.findMany({
      where: { account_id: device.accountId },
    });
    await device.remove();
    await prisma.stored_file_deletion.deleteMany({
      where: { id: { in: keys.map(({ id }) => id) } },
    });
  });

  const create = (createdAt: Date) => {
    const id = randomUUID();
    return sut.create(
      {
        id,
        accountId: device.accountId,
        storageKey: `uploads/${device.accountId}/${id}`,
        mimeType: "application/pdf",
        sizeBytes: 2048,
        fileName: null,
      },
      createdAt,
    );
  };

  it("is read only by its account", async () => {
    const upload = await create(new Date("2026-12-02T10:00:00.000Z"));
    expect(upload).toMatchObject({
      accountId: device.accountId,
      mimeType: "application/pdf",
      sizeBytes: 2048,
      fileName: null,
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    });
    expect(await sut.find(device.accountId, upload.id)).toEqual(upload);
    expect(await sut.find(randomUUID(), upload.id)).toBeNull();
    expect(await sut.findInternal(upload.id)).toEqual(upload);
    expect(await sut.findInternal(randomUUID())).toBeNull();
  });

  it("sums what the account uploaded since a moment, and only its own", async () => {
    await create(new Date("2026-12-01T09:00:00.000Z"));
    await create(new Date("2026-12-01T11:00:00.000Z"));
    await create(new Date("2026-12-02T09:00:00.000Z"));
    const since = new Date("2026-12-01T10:00:00.000Z");

    expect(await sut.usage(device.accountId, since)).toEqual({
      count: 2,
      bytes: 4096,
    });
    expect(await sut.usage(randomUUID(), since)).toEqual({
      count: 0,
      bytes: 0,
    });
  });

  it("purges the old ones, and records each file to delete", async () => {
    const old = await create(new Date("2026-11-01T00:00:00.000Z"));
    const recent = await create(new Date("2026-12-02T00:00:00.000Z"));

    expect(await sut.purgeInternal(new Date("2026-11-30T00:00:00.000Z"))).toBe(
      1,
    );
    expect(await sut.findInternal(old.id)).toBeNull();
    expect(await sut.findInternal(recent.id)).not.toBeNull();
    expect(
      await prisma.stored_file_deletion.findUnique({
        where: { storage_key: old.storageKey },
      }),
    ).toMatchObject({ account_id: device.accountId, deleted_at: null });
  });
});
