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
  afterEach(async () => {
    const keys = await prisma.stored_file_deletion.findMany({
      where: { account_id: device.accountId },
    });
    await device.remove();
    await prisma.stored_file_deletion.deleteMany({
      where: { id: { in: keys.map(({ id }) => id) } },
    });
  });

  const addMessage = (data: {
    hasMedia?: boolean;
    contentType?: "image" | "mention" | "text";
    content?: object;
    createdAt?: Date;
  }) =>
    prisma.message.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        chat_id: chatId,
        type: "INBOUND",
        content_type: data.contentType ?? "image",
        content: JSON.stringify(data.content ?? { media: {} }),
        raw: "{}",
        has_media: data.hasMedia ?? true,
        media_mime_type: "image/jpeg",
        wa_message_id: randomUUID(),
        occurred_at: new Date(),
        ...(data.createdAt && { created_at: data.createdAt }),
      },
    });

  const mediaOf = (messageId: string) =>
    prisma.message_media.findUniqueOrThrow({
      where: { message_id: messageId },
    });

  it("every message with a file gets its row, pending", async () => {
    const message = await addMessage({});
    const text = await addMessage({ hasMedia: false, contentType: "text" });
    expect(await mediaOf(message.id)).toMatchObject({
      account_id: device.accountId,
      device_id: device.deviceId,
      status: "PENDING",
      mime_type: "image/jpeg",
    });
    expect(
      await prisma.message_media.count({ where: { message_id: text.id } }),
    ).toBe(0);
  });

  it("a story mention is never kept", async () => {
    const message = await addMessage({
      contentType: "mention",
      content: { media: {}, instagram: { context: "story_mention" } },
    });
    expect((await mediaOf(message.id)).status).toBe("NOT_STORED");
  });

  it("is read only by its account, and goes through its states", async () => {
    const message = await addMessage({});
    const { id } = await mediaOf(message.id);
    expect(await sut.find("another-account", id)).toBeNull();
    expect(await sut.find(device.accountId, id)).toMatchObject({
      deviceType: "WHATSAPP",
      status: "pending",
    });
    expect(
      await sut.findByMessage(device.accountId, device.deviceId, message.id),
    ).toMatchObject({ id });

    const now = new Date();
    const claimed = await sut.claimPendingInternal(now, now, 1000);
    expect(claimed.map(({ mediaId }) => mediaId)).toContain(id);
    expect(
      (await sut.claimPendingInternal(now, now, 1000)).map((c) => c.mediaId),
    ).not.toContain(id);

    expect(await sut.stateInternal(id)).toBe("pending");
    await sut.markStoredInternal(
      id,
      { storageKey: `media/${id}`, sizeBytes: 4, mimeType: "image/png" },
      now,
    );
    expect(await sut.find(device.accountId, id)).toMatchObject({
      status: "stored",
      storageKey: `media/${id}`,
      mimeType: "image/png",
    });
    expect(await sut.stateInternal(id)).toBe("done");
    // A settled one never moves back.
    await sut.settleInternal(id, "UNAVAILABLE");
    expect((await sut.findInternal(id))?.status).toBe("stored");
    expect(await sut.reopenInternal(id)).toBe(false);
  });

  it("a failure is a dead letter, and can be tried again", async () => {
    const message = await addMessage({});
    const { id } = await mediaOf(message.id);
    await sut.failInternal({
      queue: "media-store",
      jobId: id,
      key: id,
      data: { mediaId: id },
      work: { mediaId: id },
      errorKind: "Error",
      errorMessage: "offline",
      attempts: 5,
      failedAt: new Date(),
    });
    expect(await sut.stateInternal(id)).toBe("failed");
    expect(await sut.reopenInternal(id)).toBe(true);
    expect(await sut.stateInternal(id)).toBe("pending");
    await prisma.queue_dead_letter.deleteMany({
      where: { queue: "media-store", job_id: id },
    });
  });

  it("deleting the device records every stored file to delete", async () => {
    const message = await addMessage({});
    const { id } = await mediaOf(message.id);
    const key = `media/${randomUUID()}`;
    await sut.markStoredInternal(
      id,
      { storageKey: key, sizeBytes: 1, mimeType: "image/jpeg" },
      new Date(),
    );
    await prisma.device.delete({ where: { id: device.deviceId } });
    const pending = await sut.listDeletionsInternal(10_000, new Date());
    const mine = pending.find(({ storageKey }) => storageKey === key);
    expect(mine).toBeDefined();
    await sut.markDeletedInternal([mine!.id], new Date());
    expect(
      await prisma.stored_file_deletion.findUniqueOrThrow({
        where: { storage_key: key },
      }),
    ).toMatchObject({ source: "message_media", deleted_at: expect.any(Date) });
  });

  it("the photo goes on the contact, and a new one lets the old file go", async () => {
    const now = new Date();
    expect(
      await sut.claimAvatarChecksInternal(["WHATSAPP"], now, now, 10_000),
    ).toContain(chatId);
    expect(
      await sut.claimAvatarChecksInternal(["WHATSAPP"], now, now, 10_000),
    ).not.toContain(chatId);
    expect(await sut.claimAvatarChecksInternal([], now, now, 10)).toEqual([]);

    const first = `avatars/${randomUUID()}`;
    await sut.setAvatarInternal(chatId, first, now);
    expect(await sut.findAvatar("another-account", chatId)).toBeNull();
    expect(await sut.findAvatar(device.accountId, chatId)).toMatchObject({
      storageKey: first,
    });
    await sut.setAvatarInternal(chatId, `avatars/${randomUUID()}`, now);
    expect(
      await prisma.stored_file_deletion.findUnique({
        where: { storage_key: first },
      }),
    ).toMatchObject({ source: "contact", deleted_at: null });
    expect(await sut.avatarTargetInternal(chatId)).toMatchObject({
      accountId: device.accountId,
      deviceType: "WHATSAPP",
      isGroup: false,
    });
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
    await sut.markStoredInternal(
      (await mediaOf(settled.id)).id,
      { storageKey: `media/${randomUUID()}`, sizeBytes: 1, mimeType: "x/y" },
      new Date(),
    );
    await new PrismaConversationsRepository().clearRawInternal(
      new Date(Date.UTC(2000, 0, 2)),
    );
    const raw = async (id: string) =>
      (await prisma.message.findUniqueOrThrow({ where: { id } })).raw;
    expect(await raw(settled.id)).toBeNull();
    expect(await raw(text.id)).toBeNull();
    expect(await raw(pending.id)).toBe("{}");
    expect(await raw(recent.id)).toBe("{}");
  });

  it("keeps the payload of a file too large to store: it is read live", async () => {
    const old = new Date(Date.UTC(2000, 0, 1));
    const large = await addMessage({ createdAt: old });
    await sut.settleInternal((await mediaOf(large.id)).id, "NOT_STORED");
    await new PrismaConversationsRepository().clearRawInternal(
      new Date(Date.UTC(2000, 0, 2)),
    );
    expect(
      (await prisma.message.findUniqueOrThrow({ where: { id: large.id } })).raw,
    ).toBe("{}");
  });

  it("a message deleted lets its file go, and its media is gone", async () => {
    const message = await addMessage({});
    const { id } = await mediaOf(message.id);
    const key = `media/${randomUUID()}`;
    await sut.markStoredInternal(
      id,
      { storageKey: key, sizeBytes: 1, mimeType: "image/jpeg" },
      new Date(),
    );
    await prisma.message.update({
      where: { id: message.id },
      data: { deleted_at: new Date(), deleted_scope: "EVERYONE" },
    });
    expect(await sut.findInternal(id)).toMatchObject({
      status: "unavailable",
      storageKey: null,
    });
    expect(
      await prisma.stored_file_deletion.findUnique({
        where: { storage_key: key },
      }),
    ).toMatchObject({ source: "message_media", deleted_at: null });
  });

  it("deleting for me empties the message, keeps its place and lets its file go", async () => {
    const conversations = new PrismaConversationsRepository();
    const message = await addMessage({ content: { text: "segredo" } });
    const { id } = await mediaOf(message.id);
    const key = `media/${randomUUID()}`;
    await sut.markStoredInternal(
      id,
      { storageKey: key, sizeBytes: 1, mimeType: "image/jpeg" },
      new Date(),
    );
    const now = new Date("2026-12-02T12:00:00.000Z");
    const deleteForMe = (
      accountId = device.accountId,
      deviceId = device.deviceId,
    ) => conversations.deleteForMe(accountId, deviceId, message.id, now);

    expect(await deleteForMe("another-account")).toBe("missing");
    expect(await deleteForMe(device.accountId, "another-device")).toBe(
      "missing",
    );
    expect(await deleteForMe()).toBe("deleted");
    expect(await deleteForMe()).toBe("already");

    expect(
      await prisma.message.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({
      content: "{}",
      content_type: "system",
      has_media: false,
      media_mime_type: null,
      raw: null,
      deleted_at: now,
      deleted_scope: "ME",
    });
    expect(await sut.findInternal(id)).toMatchObject({ storageKey: null });
    expect(
      await prisma.stored_file_deletion.findUnique({
        where: { storage_key: key },
      }),
    ).toMatchObject({ source: "message_media", deleted_at: null });
  });

  it("a file stored after its message went is nobody's, and is let go", async () => {
    const message = await addMessage({});
    const { id } = await mediaOf(message.id);
    await prisma.message.delete({ where: { id: message.id } });
    const key = `media/${randomUUID()}`;
    expect(
      await sut.markStoredInternal(
        id,
        { storageKey: key, sizeBytes: 1, mimeType: "image/jpeg" },
        new Date(),
      ),
    ).toBe(false);
    await sut.forgetInternal({
      storageKey: key,
      accountId: device.accountId,
      source: "message_media",
    });
    await sut.forgetInternal({
      storageKey: key,
      accountId: device.accountId,
      source: "message_media",
    });
    expect(
      await prisma.stored_file_deletion.count({ where: { storage_key: key } }),
    ).toBe(1);
  });

  it("a file that failed is not listed again in the same run", async () => {
    const key = `media/${randomUUID()}`;
    await sut.forgetInternal({
      storageKey: key,
      accountId: device.accountId,
      source: "chat",
    });
    const startedAt = new Date();
    const mine = async (since: Date) =>
      (await sut.listDeletionsInternal(10_000, since)).find(
        ({ storageKey }) => storageKey === key,
      );
    const row = await mine(startedAt);
    expect(row).toBeDefined();
    await sut.markFailedInternal([row!.id], new Date(startedAt.getTime() + 1));
    expect(await mine(startedAt)).toBeUndefined();
    // The next run tries it again.
    expect(await mine(new Date(startedAt.getTime() + 60_000))).toBeDefined();
  });

  it("a private chat that lost its contact gets a new one, which keeps the photo", async () => {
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
        name: "Sem contato",
      },
    });
    // F5 (AC-5.3): `chat_repair_contact` gives it a contact again at once.
    await prisma.chat.update({
      where: { id: lone.id },
      data: { contact_id: null },
    });
    const { contact_id } = await prisma.chat.findUniqueOrThrow({
      where: { id: lone.id },
    });
    expect(contact_id).not.toBeNull();
    const now = new Date();
    expect(await sut.setAvatarInternal(group.id, "avatars/g", now)).toBe(true);
    expect(await sut.setAvatarInternal(lone.id, "avatars/l", now)).toBe(true);
    expect(
      (await prisma.contact.findUniqueOrThrow({ where: { id: contact_id! } }))
        .avatar_key,
    ).toBe("avatars/l");
    expect(await sut.setAvatarInternal(randomUUID(), "avatars/x", now)).toBe(
      false,
    );
  });
});
