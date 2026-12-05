import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaConversationsRepository } from "./prisma-conversations.repository";
import { PrismaMessageMediaRepository } from "./prisma-message-media.repository";

describe.skipIf(noTestDatabase)("PrismaMessageMediaRepository", () => {
  const sut = new PrismaMessageMediaRepository();
  let device: SeededDevice;
  let chatId: string;

  beforeEach(async () => {
    device = await seedDevice();
    chatId = (
      await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: `${randomUUID()}@lid`,
          name: "Ana",
        },
      })
    ).id;
  });
  afterEach(() => device.remove());

  /** As every writer of `message` does: a row with a file says that the file
   *  is pending. */
  const addMessage = (
    data: {
      hasMedia?: boolean;
      contentType?: "image" | "mention" | "text";
      content?: object;
      createdAt?: Date;
      mediaStatus?: "PENDING" | "NOT_STORED" | "STORED" | null;
      mediaKey?: string;
      mediaNextAt?: Date;
    } = {},
  ) => {
    const hasMedia = data.hasMedia ?? true;
    return prisma.message.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        chat_id: chatId,
        type: "INBOUND",
        content_type: data.contentType ?? "image",
        content: JSON.stringify(data.content ?? { media: {} }),
        raw: "{}",
        has_media: hasMedia,
        media_mime_type: hasMedia ? "image/jpeg" : null,
        media_status:
          data.mediaStatus === undefined
            ? hasMedia
              ? "PENDING"
              : null
            : data.mediaStatus,
        media_key: data.mediaKey ?? null,
        media_next_at: data.mediaNextAt ?? null,
        wa_message_id: randomUUID(),
        occurred_at: new Date(),
        ...(data.createdAt && { created_at: data.createdAt }),
      },
    });
  };

  const row = (id: string) =>
    prisma.message.findUniqueOrThrow({ where: { id } });
  const stored = (key = `media/${randomUUID()}`) => ({
    storageKey: key,
    sizeBytes: 1,
    mimeType: "image/jpeg",
  });
  const NOW = new Date("2026-12-03T12:00:00.000Z");
  const inMinutes = (minutes: number) =>
    new Date(NOW.getTime() + minutes * 60_000);
  /** Only the messages of this spec: the database may have others pending. */
  const claimMine = async (
    now: Date,
    retryAt: (attempts: number) => Date = () => inMinutes(1),
  ) => {
    const mine = new Set(
      (
        await prisma.message.findMany({
          where: { device_id: device.deviceId },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    return (await sut.claimPendingInternal(now, 10_000, retryAt)).filter(
      ({ messageId }) => mine.has(messageId),
    );
  };

  it("the file of a message is the message's: read by its id, only by its account", async () => {
    const message = await addMessage();
    const text = await addMessage({ hasMedia: false, contentType: "text" });

    expect(await sut.find("another-account", message.id)).toBeNull();
    expect(
      await sut.findByMessage(device.accountId, randomUUID(), message.id),
    ).toBeNull();
    expect(
      await sut.findByMessage("another-account", device.deviceId, message.id),
    ).toBeNull();
    const expected = {
      id: message.id,
      accountId: device.accountId,
      deviceId: device.deviceId,
      messageId: message.id,
      deviceType: "WHATSAPP",
      status: "pending",
      storageKey: null,
      mimeType: "image/jpeg",
    };
    expect(await sut.find(device.accountId, message.id)).toEqual(expected);
    expect(
      await sut.findByMessage(device.accountId, device.deviceId, message.id),
    ).toEqual(expected);
    expect(await sut.findInternal(message.id)).toEqual(expected);
    // A message without media has none.
    expect(await sut.find(device.accountId, text.id)).toBeNull();
    expect(await sut.findInternal(text.id)).toBeNull();
    expect(await sut.findInternal(randomUUID())).toBeNull();
  });

  it("goes from pending to stored once, and a settled one never changes", async () => {
    const message = await addMessage();
    const file = stored();
    expect(await sut.markStoredInternal(message.id, file)).toBe(true);
    expect(await row(message.id)).toMatchObject({
      media_status: "STORED",
      media_key: file.storageKey,
      media_size: 1,
      media_mime_type: "image/jpeg",
      media_next_at: null,
    });
    expect(await sut.find(device.accountId, message.id)).toMatchObject({
      status: "stored",
      storageKey: file.storageKey,
    });
    // A second copy of the same file is nobody's.
    expect(await sut.markStoredInternal(message.id, stored())).toBe(false);
    await sut.settleInternal(message.id, "FAILED");
    expect(await row(message.id)).toMatchObject({
      media_status: "STORED",
      media_key: file.storageKey,
    });
  });

  it.each(["UNAVAILABLE", "NOT_STORED", "FAILED"] as const)(
    "a pending one settles as %s, and is not taken again",
    async (status) => {
      const message = await addMessage({ mediaNextAt: inMinutes(-1) });
      await sut.settleInternal(message.id, status);
      expect(await row(message.id)).toMatchObject({
        media_status: status,
        media_key: null,
        media_next_at: null,
      });
      expect(await claimMine(NOW)).toEqual([]);
      expect(await sut.markStoredInternal(message.id, stored())).toBe(false);
    },
  );

  describe("the media loop taking the files that wait", () => {
    it("takes each pending one once, counting the attempt and setting its next try", async () => {
      const fresh = await addMessage();
      const again = await addMessage({ mediaNextAt: inMinutes(-1) });
      const later = await addMessage({ mediaNextAt: inMinutes(5) });
      await addMessage({ hasMedia: false, contentType: "text" });
      await addMessage({ mediaStatus: "STORED", mediaKey: "media/kept" });
      await addMessage({ mediaStatus: "NOT_STORED" });
      const before = await row(fresh.id);

      const claimed = await claimMine(NOW, (attempts) => inMinutes(attempts));
      expect(claimed).toHaveLength(2);
      expect(claimed).toEqual(
        expect.arrayContaining([
          { messageId: fresh.id, attempts: 1 },
          { messageId: again.id, attempts: 1 },
        ]),
      );
      const after = await row(fresh.id);
      expect(after).toMatchObject({
        media_status: "PENDING",
        media_attempts: 1,
        media_next_at: inMinutes(1),
      });
      // The time of a receipt is not the loop's to change.
      expect(after.updated_at).toEqual(before.updated_at);

      // Its next try is its lease: nobody takes it before.
      expect(await claimMine(NOW)).toEqual([]);
      expect(
        await claimMine(inMinutes(1), (attempts) => inMinutes(attempts * 2)),
      ).toEqual(
        expect.arrayContaining([
          { messageId: fresh.id, attempts: 2 },
          { messageId: again.id, attempts: 2 },
        ]),
      );
      expect((await row(later.id)).media_attempts).toBe(0);
    });

    it("two processes at once never take the same file", async () => {
      const messages = [];
      for (let index = 0; index < 6; index += 1) {
        messages.push(await addMessage());
      }
      const rounds = await Promise.all([
        claimMine(NOW),
        claimMine(NOW),
        claimMine(NOW),
      ]);
      const taken = rounds.flat().map(({ messageId }) => messageId);
      expect(taken.sort()).toEqual(messages.map(({ id }) => id).sort());
    });

    it("takes no more than it was asked for, the ones never tried first", async () => {
      // Alone in the round: other pending rows of the database would take
      // the places.
      const tried = await addMessage({
        mediaNextAt: new Date(Date.UTC(2000, 0, 1)),
      });
      const fresh = await addMessage();
      const others = await prisma.message.count({
        where: {
          media_status: "PENDING",
          media_next_at: null,
          device_id: { not: device.deviceId },
        },
      });
      const claimed = await sut.claimPendingInternal(NOW, others + 1, () =>
        inMinutes(1),
      );
      expect(claimed).toHaveLength(others + 1);
      const ids = claimed.map(({ messageId }) => messageId);
      expect(ids).toContain(fresh.id);
      expect(ids).not.toContain(tried.id);
    });
  });

  describe("a message that was deleted", () => {
    const deleted = { deleted_at: NOW, deleted_scope: "EVERYONE" } as const;
    /** Only the keys of this spec. */
    const release = async (keys: string[]) =>
      (await sut.releaseDeletedInternal(10_000)).filter((key) =>
        keys.includes(key),
      );

    it("has no file from then on, even before the loop cleared it", async () => {
      const message = await addMessage();
      const file = stored();
      await sut.markStoredInternal(message.id, file);
      await prisma.message.update({
        where: { id: message.id },
        data: deleted,
      });
      expect(await sut.findInternal(message.id)).toMatchObject({
        status: "unavailable",
        storageKey: null,
      });
      expect(await sut.find(device.accountId, message.id)).toMatchObject({
        status: "unavailable",
        storageKey: null,
      });
    });

    it("gives its file to be deleted, once, and its row no longer names it", async () => {
      const message = await addMessage();
      const kept = await addMessage();
      const [file, other] = [stored(), stored()];
      await sut.markStoredInternal(message.id, file);
      await sut.markStoredInternal(kept.id, other);
      await prisma.message.update({
        where: { id: message.id },
        data: deleted,
      });

      const keys = [file.storageKey, other.storageKey];
      expect(await release(keys)).toEqual([file.storageKey]);
      expect(await row(message.id)).toMatchObject({
        media_status: "UNAVAILABLE",
        media_key: null,
        media_next_at: null,
      });
      expect(await release(keys)).toEqual([]);
      expect(await row(kept.id)).toMatchObject({
        media_status: "STORED",
        media_key: other.storageKey,
      });
    });

    it("deleted only in Pingo goes the same way", async () => {
      const conversations = new PrismaConversationsRepository();
      const message = await addMessage({ content: { text: "segredo" } });
      const file = stored();
      await sut.markStoredInternal(message.id, file);
      const deleteForMe = (
        accountId = device.accountId,
        deviceId = device.deviceId,
      ) => conversations.deleteForMe(accountId, deviceId, message.id, NOW);

      expect(await deleteForMe("another-account")).toBe("missing");
      expect(await deleteForMe(device.accountId, "another-device")).toBe(
        "missing",
      );
      expect(await deleteForMe()).toBe("deleted");
      expect(await deleteForMe()).toBe("already");

      expect(await row(message.id)).toMatchObject({
        content: "{}",
        content_type: "system",
        has_media: false,
        media_mime_type: null,
        raw: null,
        deleted_at: NOW,
        deleted_scope: "ME",
      });
      expect(await sut.findInternal(message.id)).toMatchObject({
        storageKey: null,
      });
      expect(await release([file.storageKey])).toEqual([file.storageKey]);
      expect((await row(message.id)).media_key).toBeNull();
    });

    it("keeps the file that another message still has: one sent again", async () => {
      const key = `media/${randomUUID()}`;
      const failed = await addMessage({ mediaStatus: "STORED", mediaKey: key });
      const again = await addMessage({ mediaStatus: "STORED", mediaKey: key });
      await prisma.message.update({ where: { id: failed.id }, data: deleted });

      expect(await release([key])).toEqual([]);
      expect((await row(failed.id)).media_key).toBeNull();
      expect((await row(again.id)).media_key).toBe(key);

      // The last one to go takes the file.
      await prisma.message.update({ where: { id: again.id }, data: deleted });
      expect(await release([key])).toEqual([key]);
    });

    it("two deleted at once with the same file give it once", async () => {
      const key = `media/${randomUUID()}`;
      for (let index = 0; index < 2; index += 1) {
        const message = await addMessage({
          mediaStatus: "STORED",
          mediaKey: key,
        });
        await prisma.message.update({
          where: { id: message.id },
          data: deleted,
        });
      }
      expect(await release([key])).toEqual([key]);
    });

    it("whose file still waited is settled, and never copied", async () => {
      const message = await addMessage();
      await prisma.message.update({
        where: { id: message.id },
        data: deleted,
      });
      expect(await sut.markStoredInternal(message.id, stored())).toBe(false);
      await sut.releaseDeletedInternal(10_000);
      expect(await row(message.id)).toMatchObject({
        media_status: "UNAVAILABLE",
        media_key: null,
      });
      expect(await claimMine(NOW)).toEqual([]);
    });
  });

  it("says whether a message of the account has a file", async () => {
    const key = `media/${randomUUID()}`;
    expect(await sut.isKeyUsed(device.accountId, key)).toBe(false);
    await addMessage({ mediaStatus: "STORED", mediaKey: key });
    expect(await sut.isKeyUsed(device.accountId, key)).toBe(true);
    expect(await sut.isKeyUsed("another-account", key)).toBe(false);
  });

  it("a file stored after its message went is nobody's", async () => {
    const message = await addMessage();
    await prisma.message.delete({ where: { id: message.id } });
    expect(await sut.markStoredInternal(message.id, stored())).toBe(false);
  });

  it("the photo goes on the chat, and a new one says which file it replaced", async () => {
    const now = new Date();
    expect(
      await sut.claimAvatarChecksInternal(["WHATSAPP"], now, now, 10_000),
    ).toContain(chatId);
    expect(
      await sut.claimAvatarChecksInternal(["WHATSAPP"], now, now, 10_000),
    ).not.toContain(chatId);
    expect(await sut.claimAvatarChecksInternal([], now, now, 10)).toEqual([]);

    const first = `avatars/${randomUUID()}`;
    expect(await sut.setAvatarInternal(chatId, first, now)).toEqual({
      saved: true,
      replaced: null,
    });
    expect(await sut.findAvatar("another-account", chatId)).toBeNull();
    expect(await sut.findAvatar(device.accountId, chatId)).toMatchObject({
      storageKey: first,
    });
    // The same key again replaced nothing.
    expect(await sut.setAvatarInternal(chatId, first, now)).toEqual({
      saved: true,
      replaced: null,
    });
    const second = `avatars/${randomUUID()}`;
    expect(await sut.setAvatarInternal(chatId, second, now)).toEqual({
      saved: true,
      replaced: first,
    });
    expect(await sut.setAvatarInternal(chatId, null, now)).toEqual({
      saved: true,
      replaced: second,
    });
    expect(await sut.findAvatar(device.accountId, chatId)).toBeNull();
    expect(await sut.avatarTargetInternal(chatId)).toMatchObject({
      accountId: device.accountId,
      deviceType: "WHATSAPP",
      isGroup: false,
    });
    expect(await sut.chatExistsInternal(chatId)).toBe(true);
    expect(await sut.chatExistsInternal(randomUUID())).toBe(false);
  });

  it("empties the payload of an old message whose file is settled", async () => {
    const old = new Date(Date.UTC(2000, 0, 1));
    const settled = await addMessage({ createdAt: old });
    const pending = await addMessage({ createdAt: old });
    const text = await addMessage({
      hasMedia: false,
      contentType: "text",
      createdAt: old,
    });
    const recent = await addMessage({ hasMedia: false, contentType: "text" });
    await sut.markStoredInternal(settled.id, stored());
    await new PrismaConversationsRepository().clearRawInternal(
      new Date(Date.UTC(2000, 0, 2)),
    );
    const raw = async (id: string) => (await row(id)).raw;
    expect(await raw(settled.id)).toBeNull();
    expect(await raw(text.id)).toBeNull();
    expect(await raw(pending.id)).toBe("{}");
    expect(await raw(recent.id)).toBe("{}");
  });

  it("keeps the payload of a file too large to store: it is read live", async () => {
    const old = new Date(Date.UTC(2000, 0, 1));
    const large = await addMessage({ createdAt: old });
    await sut.settleInternal(large.id, "NOT_STORED");
    await new PrismaConversationsRepository().clearRawInternal(
      new Date(Date.UTC(2000, 0, 2)),
    );
    expect((await row(large.id)).raw).toBe("{}");
  });

  it("a group and a private chat keep their photo the same way", async () => {
    const group = await prisma.chat.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        jid: `${randomUUID()}@g.us`,
        name: "Time",
        is_group: true,
      },
    });
    const lone = await prisma.chat.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        jid: `${randomUUID()}@lid`,
        name: "Ana",
      },
    });
    const now = new Date();
    expect(await sut.setAvatarInternal(group.id, "avatars/g", now)).toEqual({
      saved: true,
      replaced: null,
    });
    expect(await sut.setAvatarInternal(lone.id, "avatars/l", now)).toEqual({
      saved: true,
      replaced: null,
    });
    for (const [chat, key] of [
      [group, "avatars/g"],
      [lone, "avatars/l"],
    ] as const) {
      expect(await sut.findAvatar(device.accountId, chat.id)).toEqual({
        storageKey: key,
        checkedAt: now,
      });
    }
    expect(await sut.setAvatarInternal(randomUUID(), "avatars/x", now)).toEqual(
      { saved: false, replaced: null },
    );
  });
});
