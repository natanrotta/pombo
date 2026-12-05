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

  /** A whole import, as Meta had them when it started. */
  const run = (templates: MetaTemplate[], startedAt = new Date()) =>
    sut.saveImport(device.officialAccountId, templates, startedAt, new Date());
  const names = async () =>
    (await sut.list(device.officialAccountId)).map(
      (found) => found.toJSON().name,
    );

  beforeEach(async () => {
    device = await seedOfficial();
  });
  afterEach(() => device.remove());

  it("imports them all, and then removes what is not at Meta any more", async () => {
    expect(await sut.lastSync(device.officialAccountId)).toBeNull();
    await run([template("1"), template("2"), template("3")]);
    expect(await names()).toEqual(["t_1", "t_2", "t_3"]);

    await run([template("2", { status: "PAUSED" }), template("4")]);
    expect(await names()).toEqual(["t_2", "t_4"]);
    const [paused] = await sut.list(device.officialAccountId);
    expect(paused!.toJSON()).toMatchObject({
      status: "PAUSED",
      canSend: false,
    });

    await run([template("1")]); // it came back
    expect(await names()).toEqual(["t_1"]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "DONE",
      savedTemplates: 1,
      errorReason: null,
    });
  });

  it("an import that Meta refused changes no template", async () => {
    await run([template("1"), template("2")]);
    await expect(
      sut.failImport(device.officialAccountId, "auth_invalid", NOW),
    ).resolves.toMatchObject({ status: "FAILED", errorReason: "auth_invalid" });
    expect(await names()).toEqual(["t_1", "t_2"]);
    expect(await sut.lastSync(device.officialAccountId)).toEqual({
      status: "FAILED",
      savedTemplates: 0,
      errorReason: "auth_invalid",
      startedAt: NOW.toISOString(),
      finishedAt: NOW.toISOString(),
    });
    await run([template("1")]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "DONE",
      errorReason: null,
    });
  });

  it("an error while it is saved saves nothing", async () => {
    await run([template("old")]);
    const broken = template("2", { name: null as unknown as string });
    await expect(run([template("1"), broken])).rejects.toThrow();
    expect(await names()).toEqual(["t_old"]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      savedTemplates: 1,
    });
  });

  it("imports at once take turns, and each is saved whole", async () => {
    const sets = [
      [template("a"), template("b")],
      [template("c")],
      [template("d"), template("e"), template("f")],
    ];
    const saved = await Promise.all(sets.map((set) => run(set)));
    expect(saved.every((sync) => sync?.status === "DONE")).toBe(true);
    const found = await names();
    expect(sets.map((set) => set.map(({ name }) => name))).toContainEqual(
      found,
    );
  });

  it("is null for a WABA that is gone", async () => {
    const gone = randomUUID();
    expect(await sut.saveImport(gone, [template("1")], NOW, NOW)).toBeNull();
    expect(await sut.failImport(gone, "x", NOW)).toBeNull();
  });

  it("does not undo what a webhook said since the import started", async () => {
    await run([template("1", { status: "PENDING" }), template("2")]);
    const startedAt = new Date(Date.now() - 1000);
    await sut.applyChange(device.wabaId, "1", { status: "APPROVED" });
    // Meta read it before the webhook, and had no "2" yet.
    await run(
      [template("1", { status: "PENDING", name: "renamed" })],
      startedAt,
    );
    const read = async () =>
      (await sut.list(device.officialAccountId)).map((found) => found.toJSON());
    expect(await read()).toMatchObject([
      { name: "renamed", status: "APPROVED" },
      { name: "t_2" },
    ]);

    // A later import is newer than that webhook.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await run([template("1", { status: "PAUSED" })]);
    expect((await read()).map(({ status }) => status)).toEqual(["PAUSED"]);
  });

  it("a webhook changes one template, and only of its own account", async () => {
    await run([template("1"), template("2")]);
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
      await sut.saveImport(officialAccountId, templates, NOW, NOW);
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
      await importInto(device.officialAccountId, []);
      await sut.failImport(other.officialAccountId, "auth_invalid", NOW);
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
