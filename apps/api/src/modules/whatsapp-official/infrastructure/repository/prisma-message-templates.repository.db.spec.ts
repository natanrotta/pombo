import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { MetaTemplate } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import { seedOfficial } from "@modules/whatsapp-official/test/official.seed";
import type { Prisma } from "@generated/prisma/client";
import { noTestDatabase } from "@test/database";
import { fakeContentCipher } from "@test/mocks";
import { PrismaMessageTemplatesRepository } from "./prisma-message-templates.repository";
import { PrismaOfficialAccountsRepository } from "./prisma-official-accounts.repository";

const NOW = new Date("2026-01-01T12:00:00.000Z");

const template = (id: string, change: Partial<MetaTemplate> = {}) => ({
  id,
  name: `t_${id}`,
  language: "pt_BR",
  category: "UTILITY",
  status: "APPROVED",
  quality: "GREEN",
  rejectedReason: null,
  parameterFormat: "POSITIONAL",
  components: [{ type: "BODY", text: "Oi {{1}}" }],
  ...change,
});

describe.skipIf(noTestDatabase)("PrismaMessageTemplatesRepository", () => {
  const sut = new PrismaMessageTemplatesRepository();
  let device: Awaited<ReturnType<typeof seedOfficial>>;

  const start = (now = new Date()) =>
    sut.startSync(device.officialAccountId, now);
  const run = async (pages: MetaTemplate[][]) => {
    const { id: syncId } = await start();
    for (const [page, templates] of pages.entries()) {
      const isLast = page === pages.length - 1;
      await sut.savePage(
        { syncId, page },
        { templates, nextCursor: isLast ? null : `c${page}` },
        new Date(),
      );
    }
    return syncId;
  };
  const names = async () =>
    (await sut.list(device.officialAccountId)).map(
      (found) => found.toJSON().name,
    );
  const failure = (syncId: string) => ({
    queue: "spec",
    jobId: syncId,
    key: syncId,
    data: { syncId, page: 0 },
    work: { syncId, page: 0 },
    errorKind: "X",
    errorMessage: "",
    attempts: 1,
    failedAt: new Date(),
  });

  beforeEach(async () => {
    device = await seedOfficial();
  });
  afterEach(() => device.remove());

  it("imports every page, and then removes what is not at Meta any more", async () => {
    await run([[template("1"), template("2")], [template("3")]]);
    expect(await names()).toEqual(["t_1", "t_2", "t_3"]);

    await run([[template("2", { status: "PAUSED" })], [template("4")]]);
    expect(await names()).toEqual(["t_2", "t_4"]);
    const [paused] = await sut.list(device.officialAccountId);
    expect(paused!.toJSON()).toMatchObject({
      status: "PAUSED",
      canSend: false,
    });

    await run([[template("1")]]); // it came back
    expect(await names()).toEqual(["t_1"]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "DONE",
      savedTemplates: 1,
    });
  });

  it("an import that stops halfway removes nothing", async () => {
    await run([[template("1"), template("2")]]);
    const { id: syncId } = await start();
    await sut.savePage(
      { syncId, page: 0 },
      { templates: [template("1")], nextCursor: "c0" },
      NOW,
    );
    await sut.endSync(syncId, "auth_invalid", NOW);
    expect(await names()).toEqual(["t_1", "t_2"]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "FAILED",
      errorReason: "auth_invalid",
    });
  });

  it("jobs of one page at once save it once, and only in its turn", async () => {
    await run([[template("old")]]);
    const { id: syncId } = await start();
    const save = (page: number) =>
      sut.savePage(
        { syncId, page },
        {
          templates: [template(`${page}a`), template(`${page}b`)],
          nextCursor: page === 3 ? null : `c${page}`,
        },
        NOW,
      );
    expect(await save(1)).toBe(false);
    for (const page of [0, 1, 2, 3]) {
      const saved = await Promise.all([save(page), save(page), save(page)]);
      expect(saved.filter(Boolean)).toHaveLength(1);
      expect(await save(page)).toBe(false);
    }
    expect(await names()).toHaveLength(8);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "DONE",
      savedTemplates: 8,
    });
  });

  it("an error while a page is saved leaves the import where it was", async () => {
    const { id: syncId } = await start();
    const page = { syncId, page: 0 };
    const broken = template("2", { name: null as unknown as string });
    await expect(
      sut.savePage(
        page,
        { templates: [template("1"), broken], nextCursor: null },
        NOW,
      ),
    ).rejects.toThrow();
    expect(await names()).toEqual([]);
    expect(await sut.findPageToFetch(page)).toMatchObject({ cursor: null });
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "RUNNING",
      savedTemplates: 0,
    });
  });

  it("only one import runs, however many ask for one", async () => {
    const started = await Promise.all([start(), start(), start(), start()]);
    expect(started.filter(({ isNew }) => isNew)).toHaveLength(1);
    expect(new Set(started.map(({ id }) => id)).size).toBe(1);
  });

  it("knows which page to fetch, and where it starts", async () => {
    const { id: syncId } = await start();
    const { officialAccountId } = device;
    expect(await sut.findPageToFetch({ syncId, page: 0 })).toEqual({
      officialAccountId,
      cursor: null,
    });
    expect(await sut.findPageToFetch({ syncId, page: 1 })).toBeNull();

    await sut.savePage(
      { syncId, page: 0 },
      { templates: [], nextCursor: "c0" },
      NOW,
    );
    expect(await sut.findPageToFetch({ syncId, page: 0 })).toBeNull();
    expect(await sut.findPageToFetch({ syncId, page: 1 })).toEqual({
      officialAccountId,
      cursor: "c0",
    });
    await sut.endSync(syncId, "x", NOW);
    expect(await sut.findPageToFetch({ syncId, page: 1 })).toBeNull();
  });

  it("the sweep finds exactly what an import still needs", async () => {
    const { id: syncId } = await start(NOW);
    const later = new Date(NOW.getTime() + 60_000);
    const pending = async (before = later) =>
      (await sut.listPendingPages(before, 10_000))
        .filter(({ work }) => work.syncId === syncId)
        .map(({ work }) => work.page);
    expect(await pending(NOW)).toEqual([]);
    expect(await pending()).toEqual([0]);

    await sut.savePage(
      { syncId, page: 0 },
      { templates: [], nextCursor: "c0" },
      NOW,
    );
    expect(await pending()).toEqual([1]);

    await sut.savePage(
      { syncId, page: 1 },
      { templates: [], nextCursor: null },
      NOW,
    );
    expect(await pending()).toEqual([]);
    expect(await sut.syncState(syncId)).toBe("done");
  });

  it("a job whose data does not fit has no import, and changes none", async () => {
    const { id: syncId } = await start(NOW);
    const job = randomUUID();
    await sut.failSync({ ...failure(job), data: {}, work: null }, NOW);
    expect(await sut.syncState(syncId)).toBe("pending");
    await prisma.queue_dead_letter.deleteMany({ where: { job_id: job } });
  });

  it("a failed import can run again, unless there is a newer one", async () => {
    const { id: syncId } = await start(NOW);
    await sut.savePage(
      { syncId, page: 0 },
      { templates: [], nextCursor: "c0" },
      NOW,
    );
    await sut.failSync(failure(syncId), NOW);
    expect(await sut.syncState(syncId)).toBe("failed");
    expect(await sut.reopenSync(syncId, NOW)).toBe(true);
    expect(await sut.syncState(syncId)).toBe("pending");
    expect(await sut.findPageToFetch({ syncId, page: 1 })).toMatchObject({
      cursor: "c0",
    });

    await sut.endSync(syncId, "x", NOW);
    await start(new Date(NOW.getTime() + 1));
    expect(await sut.reopenSync(syncId, NOW)).toBe(false);
    expect(await sut.syncState(randomUUID())).toBe("gone");
    await prisma.queue_dead_letter.deleteMany({ where: { job_id: syncId } });
  });

  it("a page does not undo what a webhook said since the import started", async () => {
    await run([[template("1", { status: "PENDING" })]]);
    const { id: syncId } = await start(new Date(Date.now() - 1000));
    const page = { syncId, page: 0 };
    await sut.applyChange(device.wabaId, "1", { status: "APPROVED" });
    await sut.savePage(
      page,
      {
        templates: [template("1", { status: "PENDING", name: "renamed" })],
        nextCursor: null,
      },
      new Date(),
    );
    const read = async () =>
      (await sut.list(device.officialAccountId))[0]!.toJSON();
    expect(await read()).toMatchObject({ name: "renamed", status: "APPROVED" });

    // A later import is newer than that webhook.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await run([[template("1", { status: "PAUSED" })]]);
    expect((await read()).status).toBe("PAUSED");
  });

  it("what changes during an import starts another one after it", async () => {
    const { officialAccountId } = device;
    expect(await sut.requestAnotherSync(officialAccountId)).toBe(false);
    const { id: syncId } = await start();
    expect(await sut.requestAnotherSync(officialAccountId)).toBe(true);
    const page = { syncId, page: 0 };
    const last = { templates: [], nextCursor: null };
    expect(await sut.savePage(page, last, new Date())).toBe(true);
    expect(await sut.savePage(page, last, new Date())).toBe(false);

    expect(await sut.syncState(syncId)).toBe("done");
    const running = await prisma.message_template_sync.findMany({
      where: { official_account_id: officialAccountId, status: "RUNNING" },
    });
    expect(running).toMatchObject([
      { run_again: false, next_page: 0, next_cursor: null },
    ]);
    const pending = await sut.listPendingPages(
      new Date(Date.now() + 1000),
      10_000,
    );
    expect(pending.map(({ work }) => work)).toContainEqual({
      syncId: running[0]!.id,
      page: 0,
    });
  });

  it.each(["refused", "failed"])(
    "also when that one is %s, but only once",
    async (ending) => {
      const { officialAccountId } = device;
      const end = (syncId: string) =>
        ending === "refused"
          ? sut.endSync(syncId, "auth_invalid", new Date())
          : sut.failSync(failure(syncId), new Date());
      const running = () =>
        prisma.message_template_sync.findMany({
          where: { official_account_id: officialAccountId, status: "RUNNING" },
        });
      const { id } = await start(new Date(Date.now() - 1000));
      await sut.requestAnotherSync(officialAccountId);
      await end(id);
      expect(await sut.syncState(id)).toBe("failed");
      const [next, ...others] = await running();
      expect(others).toEqual([]);

      await end(next!.id);
      expect(await running()).toEqual([]);
      await prisma.queue_dead_letter.deleteMany({
        where: { job_id: { in: [id, next!.id] } },
      });
    },
  );

  it("a webhook changes one template, and only of its own account", async () => {
    await run([[template("1"), template("2")]]);
    const other = await seedOfficial();
    try {
      await sut.applyChange(other.wabaId, "1", { status: "DISABLED" });
      await sut.applyChange(device.wabaId, "1", {
        status: "REJECTED",
        rejectedReason: "SCAM",
      });
      await sut.applyChange(device.wabaId, "unknown", { quality: "RED" });
    } finally {
      await other.remove();
    }
    const [first, second] = await sut.list(device.officialAccountId);
    expect(first!.toJSON()).toMatchObject({
      status: "REJECTED",
      rejectedReason: "SCAM",
      quality: "GREEN",
    });
    expect(second!.toJSON().status).toBe("APPROVED");
    expect(await sut.find(randomUUID(), first!.id)).toBeNull();
    expect((await sut.find(device.officialAccountId, first!.id))?.id).toBe(
      first!.id,
    );
  });
  describe("the list of the whole account", () => {
    let other: Awaited<ReturnType<typeof seedOfficial>>;
    beforeEach(async () => {
      other = await seedOfficial();
    });
    afterEach(() => other.remove());

    const importInto = async (
      officialAccountId: string,
      templates: MetaTemplate[],
    ) => {
      const { id: syncId } = await sut.startSync(officialAccountId, NOW);
      await sut.savePage(
        { syncId, page: 0 },
        { templates, nextCursor: null },
        NOW,
      );
    };
    /** A second WABA of the account of `device`, with a device of its own. */
    const secondWaba = async () => {
      const waba = await prisma.whatsapp_official_account.create({
        data: {
          account_id: device.accountId,
          waba_id: randomUUID(),
          token_encrypted: "sealed",
          token_checked_at: NOW,
        },
      });
      const second = await prisma.device.create({
        data: {
          account_id: device.accountId,
          type: "WHATSAPP_OFFICIAL",
          name: randomUUID(),
          identifier: "5512",
          signing_secret: "secret",
        },
      });
      await prisma.device_whatsapp_official.create({
        data: {
          device_id: second.id,
          account_id: device.accountId,
          official_account_id: waba.id,
          phone_number_id: randomUUID(),
          display_phone_number: "+55 12",
        },
      });
      return { officialAccountId: waba.id, deviceId: second.id };
    };
    const namesOf = async (officialAccountId: string | null, limit = 100) =>
      (await sut.listByAccount(device.accountId, officialAccountId, limit)).map(
        (found) => found.toJSON().name,
      );

    it("has every WABA of the account, or one, and nothing of another account", async () => {
      const second = await secondWaba();
      await importInto(device.officialAccountId, [
        template("b"),
        template("a"),
      ]);
      await importInto(second.officialAccountId, [template("c")]);
      await importInto(other.officialAccountId, [template("z")]);

      expect(await namesOf(null)).toEqual(["t_a", "t_b", "t_c"]);
      expect(await namesOf(second.officialAccountId)).toEqual(["t_c"]);
      expect(await namesOf(other.officialAccountId)).toEqual([]);
      expect(await namesOf(null, 2)).toEqual(["t_a", "t_b"]);
      const [first] = await sut.listByAccount(device.accountId, null, 1);
      expect(first).toMatchObject({
        officialAccountId: device.officialAccountId,
        metaTemplateId: "a",
      });
    });

    it("leaves out what is not at Meta any more", async () => {
      await importInto(device.officialAccountId, [
        template("a"),
        template("b"),
      ]);
      await importInto(device.officialAccountId, [template("b")]);
      expect(await namesOf(null)).toEqual(["t_b"]);
    });

    it("knows the WABAs and their devices", async () => {
      const second = await secondWaba();
      const accounts = new PrismaOfficialAccountsRepository(
        fakeContentCipher(),
      );
      expect(await accounts.listAccounts(device.accountId)).toEqual([
        {
          officialAccountId: device.officialAccountId,
          wabaId: device.wabaId,
          deviceIds: [device.deviceId],
        },
        {
          officialAccountId: second.officialAccountId,
          wabaId: expect.any(String),
          deviceIds: [second.deviceId],
        },
      ]);
      expect(await accounts.listAccounts(randomUUID())).toEqual([]);
    });

    it("gives the newest import of each WABA", async () => {
      const second = await secondWaba();
      await sut.startSync(device.officialAccountId, new Date("2026-01-01"));
      const newer = await sut.startSync(
        other.officialAccountId,
        new Date("2026-01-02"),
      );
      await sut.endSync(newer.id, "auth_invalid", NOW);
      const syncs = await sut.lastSyncs([
        device.officialAccountId,
        second.officialAccountId,
        other.officialAccountId,
      ]);
      expect([...syncs.keys()].sort()).toEqual(
        [device.officialAccountId, other.officialAccountId].sort(),
      );
      expect(syncs.get(other.officialAccountId)).toMatchObject({
        status: "FAILED",
        errorReason: "auth_invalid",
      });
      expect(await sut.lastSyncs([])).toEqual(new Map());
    });

    describe("its sends", () => {
      const DAY_MS = 24 * 60 * 60 * 1000;
      const ago = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

      const chatOf = async (of: { accountId: string; deviceId: string }) =>
        prisma.chat.create({
          data: {
            account_id: of.accountId,
            device_id: of.deviceId,
            type: "WHATSAPP_OFFICIAL",
            phone: "5511999990000",
          },
        });
      const send = async (
        of: { accountId: string; deviceId: string },
        chatId: string,
        templateId: string,
        createdAt: Date,
        data: Partial<Prisma.messageUncheckedCreateInput> = {},
      ) =>
        prisma.message.create({
          data: {
            account_id: of.accountId,
            device_id: of.deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            status: "DELIVERY_ACK",
            source: "dashboard",
            content_type: "template",
            content: "c",
            template_id: templateId,
            occurred_at: createdAt,
            created_at: createdAt,
            ...data,
          },
        });

      it("counts those of the last 30 days, failed ones left out, of a device or all", async () => {
        const second = await secondWaba();
        const mine = { accountId: device.accountId, deviceId: device.deviceId };
        const theOther = {
          accountId: device.accountId,
          deviceId: second.deviceId,
        };
        const [chat, secondChat, foreignChat] = await Promise.all([
          chatOf(mine),
          chatOf(theOther),
          chatOf(other),
        ]);
        await send(mine, chat.id, "template-a", ago(1));
        await send(mine, chat.id, "template-a", ago(29));
        await send(mine, chat.id, "template-a", ago(31));
        await send(mine, chat.id, "template-a", ago(2), {
          status: "FAILED",
          failed_at: ago(2),
        });
        await send(mine, chat.id, "template-b", ago(3), { status: null });
        await send(theOther, secondChat.id, "template-a", ago(4));
        await send(other, foreignChat.id, "template-a", ago(1));

        const since = ago(30);
        expect(await sut.countSends(device.accountId, since, null)).toEqual(
          new Map([
            ["template-a", 3],
            ["template-b", 1],
          ]),
        );
        expect(
          await sut.countSends(device.accountId, since, device.deviceId),
        ).toEqual(
          new Map([
            ["template-a", 2],
            ["template-b", 1],
          ]),
        );
        expect(await sut.countSends(randomUUID(), since, null)).toEqual(
          new Map(),
        );
      });
    });

    it("finds the WABAs whose import is old, the oldest first", async () => {
      const stale = async () =>
        (
          await sut.listStaleInternal(
            {
              startedBefore: new Date("2026-01-05"),
              failedBefore: new Date("2026-01-05"),
              waitingReasons: ["auth_invalid"],
            },
            10_000,
          )
        ).filter((id) =>
          [device.officialAccountId, other.officialAccountId].includes(id),
        );
      const setStatus = (deviceId: string, status: "ACTIVE" | "BLOCKED") =>
        prisma.device_whatsapp_official.update({
          where: { device_id: deviceId },
          data: { status },
        });
      // Waiting for Meta's first webhook still works.
      expect(await stale()).toEqual(
        expect.arrayContaining([
          device.officialAccountId,
          other.officialAccountId,
        ]),
      );

      await setStatus(other.deviceId, "BLOCKED");
      await setStatus(device.deviceId, "ACTIVE");
      expect(await stale()).toEqual([device.officialAccountId]);

      await setStatus(other.deviceId, "ACTIVE");
      await sut.startSync(device.officialAccountId, new Date("2026-01-01"));
      await sut.startSync(other.officialAccountId, new Date("2026-01-02"));
      expect(await stale()).toEqual([
        device.officialAccountId,
        other.officialAccountId,
      ]);

      const { id } = await sut.startSync(
        other.officialAccountId,
        new Date("2026-01-02"),
      );
      await sut.endSync(id, "x", NOW);
      await sut.startSync(other.officialAccountId, new Date("2026-01-06"));
      expect(await stale()).toEqual([device.officialAccountId]);
    });

    it("finds a failed import sooner, unless it failed on the token", async () => {
      const stale = async (failedBefore: string) =>
        (
          await sut.listStaleInternal(
            {
              startedBefore: new Date("2026-01-05T06:00:00Z"),
              failedBefore: new Date(failedBefore),
              waitingReasons: ["auth_invalid"],
            },
            10_000,
          )
        ).filter((id) =>
          [device.officialAccountId, other.officialAccountId].includes(id),
        );
      const failAt = async (officialAccountId: string, reason: string) => {
        const { id } = await sut.startSync(
          officialAccountId,
          new Date("2026-01-05T10:00:00Z"),
        );
        await sut.endSync(id, reason, new Date("2026-01-05T10:05:00Z"));
      };
      await failAt(device.officialAccountId, "rate_limited");
      await failAt(other.officialAccountId, "auth_invalid");

      expect(await stale("2026-01-05T11:30:00Z")).toEqual([
        device.officialAccountId,
      ]);
      expect(await stale("2026-01-05T10:00:00Z")).toEqual([]);
    });

    it("never gives a WABA of another account to a request", async () => {
      await importInto(other.officialAccountId, [template("z")]);
      const accounts = new PrismaOfficialAccountsRepository(
        fakeContentCipher(),
      );
      const mine = await accounts.listAccounts(device.accountId);
      expect(mine.map((waba) => waba.officialAccountId)).toEqual([
        device.officialAccountId,
      ]);
      expect(
        (await accounts.listAccounts(other.accountId)).map(
          (waba) => waba.officialAccountId,
        ),
      ).toEqual([other.officialAccountId]);
      expect(await namesOf(null)).toEqual([]);
      expect(await namesOf(other.officialAccountId)).toEqual([]);
      expect(
        (await sut.listByAccount(other.accountId, null, 100)).map(
          (found) => found.toJSON().name,
        ),
      ).toEqual(["t_z"]);
    });
  });
});
