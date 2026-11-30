import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { MetaTemplate } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import { seedOfficial } from "@modules/whatsapp-official/test/official.seed";
import { noTestDatabase } from "@test/database";
import { PrismaMessageTemplatesRepository } from "./prisma-message-templates.repository";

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
      );
      await sut.applyPage({ syncId, page }, new Date());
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
    );
    await sut.applyPage({ syncId, page: 0 }, NOW);
    await sut.endSync(syncId, "auth_invalid", NOW);
    expect(await names()).toEqual(["t_1", "t_2"]);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "FAILED",
      errorReason: "auth_invalid",
    });
  });

  it("pages saved in any order, twice, or together end once and right", async () => {
    await run([[template("old")]]);
    const { id: syncId } = await start();
    const pages = [0, 1, 2, 3];
    for (const page of pages) {
      await sut.savePage(
        { syncId, page },
        {
          templates: [template(`${page}a`), template(`${page}b`)],
          nextCursor: page === 3 ? null : `c${page}`,
        },
      );
    }
    await Promise.all(
      [...pages, ...pages]
        .reverse()
        .map((page) => sut.applyPage({ syncId, page }, NOW)),
    );
    expect(await names()).toHaveLength(8);
    expect(await sut.lastSync(device.officialAccountId)).toMatchObject({
      status: "DONE",
      savedTemplates: 8,
    });
    // Only until it is saved.
    const kept = await prisma.message_template_sync_page.findMany({
      where: { sync_id: syncId },
    });
    expect(kept.map(({ templates }) => templates)).toEqual([[], [], [], []]);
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
    const pending = async (kind: "fetch" | "save", before = later) =>
      (await sut.claimPendingPages(kind, before, 10_000))
        .filter(({ work }) => work.syncId === syncId)
        .map(({ work }) => work.page);
    expect(await pending("fetch", NOW)).toEqual([]);
    expect(await pending("fetch")).toEqual([0]);

    await sut.savePage(
      { syncId, page: 0 },
      { templates: [], nextCursor: "c0" },
    );
    expect([await pending("fetch"), await pending("save")]).toEqual([[1], [0]]);

    await sut.savePage(
      { syncId, page: 1 },
      { templates: [], nextCursor: null },
    );
    await sut.applyPage({ syncId, page: 0 }, NOW);
    expect([await pending("fetch"), await pending("save")]).toEqual([[], [1]]);
    await sut.applyPage({ syncId, page: 1 }, NOW);
    expect(await pending("save")).toEqual([]);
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
    await sut.failSync(failure(syncId), NOW);
    expect(await sut.syncState(syncId)).toBe("failed");
    expect(await sut.reopenSync(syncId, NOW)).toBe(true);
    expect(await sut.syncState(syncId)).toBe("pending");

    await sut.endSync(syncId, "x", NOW);
    await start(new Date(NOW.getTime() + 1));
    expect(await sut.reopenSync(syncId, NOW)).toBe(false);
    expect(await sut.syncState(randomUUID())).toBe("gone");
    await prisma.queue_dead_letter.deleteMany({ where: { job_id: syncId } });
  });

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
});
