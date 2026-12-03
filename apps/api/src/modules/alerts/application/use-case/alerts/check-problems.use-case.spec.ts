import { CheckProblemsUseCase } from "./check-problems.use-case";
import { mockAlertsRepository } from "@modules/alerts/test/mock-alerts.repository";
import type { DueAlert } from "@modules/alerts/domain/repository/alerts-repository.interface";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import {
  mockAppConfig,
  mockLoggerProvider,
  mockMailProvider,
  mockQueueProvider,
} from "@test/mocks";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";

const TO = "operator@example.com";
const START = new Date("2026-01-20T12:00:00Z");

describe("CheckProblemsUseCase", () => {
  const setup = (config = {}) => {
    const alerts = mockAlertsRepository();
    const devices = new InMemoryDevicesRepository();
    const gateway = new FakeWhatsAppGateway();
    const mail = mockMailProvider();
    const logger = mockLoggerProvider();
    const queues = mockQueueProvider();
    const countOpen = vi
      .fn<IDeadLettersRepository["countOpen"]>()
      .mockResolvedValue({});
    const sut = new CheckProblemsUseCase(
      alerts,
      devices,
      gateway,
      queues,
      {
        countOpen,
      } as Partial<IDeadLettersRepository> as IDeadLettersRepository,
      mail,
      mockAppConfig({
        ALERT_EMAIL_TO: TO,
        WHATSAPP_ENABLED: true,
        ALERT_DISCONNECTED_MINUTES: 5,
        FRONTEND_URL: "https://app.example.com/",
        ...config,
      }),
      logger,
    );
    const { id } = devices.seed({
      name: "Atendimento",
      identifier: "5511999991234",
      status: "CONNECTED",
      statusChangedAt: new Date(START.getTime() - 3_600_000),
    });
    return {
      sut,
      alerts,
      devices,
      gateway,
      queues,
      countOpen,
      mail,
      logger,
      id,
    };
  };
  const minutes = (n: number) => vi.advanceTimersByTime(n * 60_000);

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });
  afterEach(() => vi.useRealTimers());

  it("does nothing without somebody to tell", async () => {
    const { sut, alerts, gateway } = setup({ ALERT_EMAIL_TO: undefined });
    gateway.health = "down";
    await sut.execute();
    expect(alerts.open).not.toHaveBeenCalled();
    expect(alerts.claimDue).not.toHaveBeenCalled();
  });

  it("without the unofficial WhatsApp, it only leaves the connector out", async () => {
    const { sut, alerts, gateway, queues } = setup({ WHATSAPP_ENABLED: false });
    gateway.health = "down";
    queues.getStatuses.mockResolvedValue(null);
    await sut.execute();
    expect(alerts.open.mock.calls.map(([{ kind }]) => kind)).toEqual([
      "queue_down",
    ]);
    expect(alerts.claimDue).toHaveBeenCalled();
  });

  describe("Instagram devices", () => {
    it.each([
      ["CREDENTIALS_INVALID", "instagram_credentials"],
      ["BLOCKED", "instagram_blocked"],
    ] as const)("%s is told at once, as Instagram", async (status, kind) => {
      const { sut, alerts, devices } = setup();
      const { id } = devices.seedInstagram({ status });
      await sut.execute();
      expect(alerts.open).toHaveBeenCalledWith(
        {
          key: `connection:${id}`,
          deviceId: id,
          kind,
          urgent: true,
          notifyAt: START,
        },
        START,
      );
    });

    it("has no quality sign, and ends a problem once it lasts", async () => {
      const { sut, alerts, devices } = setup();
      const { id } = devices.seedInstagram({
        status: "ACTIVE",
        statusChangedAt: new Date(START.getTime() - 60 * 60_000),
      });
      await sut.execute();
      expect(alerts.resolve).toHaveBeenCalledWith(`connection:${id}`, START);
      expect(alerts.open).not.toHaveBeenCalledWith(
        expect.objectContaining({ kind: "official_quality" }),
        expect.anything(),
      );
    });
  });

  describe("official devices", () => {
    it.each([
      ["CREDENTIALS_INVALID", "official_credentials"],
      ["BLOCKED", "official_blocked"],
    ] as const)("%s is told at once", async (status, kind) => {
      const { sut, alerts, devices } = setup();
      const { id } = devices.seedOfficial({ status });
      await sut.execute();
      expect(alerts.open).toHaveBeenCalledWith(
        {
          key: `connection:${id}`,
          deviceId: id,
          kind,
          urgent: true,
          notifyAt: START,
        },
        START,
      );
    });

    it.each(["ACTIVE", "PENDING_WEBHOOK"] as const)(
      "%s ends the problem, once it lasts",
      async (status) => {
        const { sut, alerts, devices } = setup();
        const since = (minutes: number) =>
          devices.seedOfficial({
            status,
            statusChangedAt: new Date(START.getTime() - minutes * 60_000),
          }).id;
        const [old, recent] = [since(60), since(59)];
        await sut.execute();
        expect(alerts.open).not.toHaveBeenCalled();
        expect(alerts.resolve).toHaveBeenCalledWith(`connection:${old}`, START);
        expect(alerts.resolve).not.toHaveBeenCalledWith(
          `connection:${recent}`,
          START,
        );
      },
    );

    it("a token near its end is an early sign, of Instagram too", async () => {
      const { sut, alerts, devices } = setup();
      const soon = new Date(START.getTime() + 10 * 24 * 60 * 60_000);
      const later = new Date(START.getTime() + 40 * 24 * 60 * 60_000);
      const official = devices.seedOfficial({ tokenExpiresAt: soon });
      const instagram = devices.seedInstagram({ tokenExpiresAt: soon });
      const fine = devices.seedOfficial({ tokenExpiresAt: later });
      await sut.execute();
      expect(alerts.open.mock.calls.map(([alert]) => alert)).toMatchObject([
        { key: `token:${official.id}`, kind: "token_expiring", urgent: true },
        { key: `token:${instagram.id}`, kind: "token_expiring" },
      ]);
      expect(alerts.discard).toHaveBeenCalledWith([`token:${fine.id}`]);
    });

    it("a red quality is an early sign", async () => {
      const { sut, alerts, devices } = setup();
      const { id } = devices.seedOfficial({ qualityRating: "RED" });
      await sut.execute();
      expect(alerts.open.mock.calls.map(([alert]) => alert)).toMatchObject([
        { key: `quality:${id}`, kind: "official_quality" },
      ]);
    });

    it("do not depend on the connector", async () => {
      const { sut, alerts, devices, gateway } = setup();
      gateway.health = "down";
      devices.seedOfficial({ status: "BLOCKED" });
      await sut.execute();
      expect(alerts.open.mock.calls.map(([{ kind }]) => kind)).toEqual([
        "official_blocked",
        "connector_down",
      ]);
    });
  });

  describe("queues", () => {
    const status = {
      name: "q",
      waiting: 0,
      active: 0,
      delayed: 0,
      failed: 0,
      workers: 1,
      oldestWaitingMs: null,
    };

    it.each([{ workers: 0 }, { oldestWaitingMs: 5 * 60_000 + 1 }])(
      "%j is a stalled queue, after a while",
      async (change) => {
        const { sut, alerts, queues } = setup();
        queues.getStatuses.mockResolvedValue([{ ...status, ...change }]);
        await sut.execute();
        expect(alerts.open).toHaveBeenCalledWith(
          {
            key: "queue:q",
            deviceId: null,
            kind: "queue_stalled",
            urgent: false,
            notifyAt: new Date(START.getTime() + 2 * 60_000),
          },
          START,
        );
      },
    );

    it("a working queue ends its problem", async () => {
      const { sut, alerts, queues } = setup();
      queues.getStatuses.mockResolvedValue([status]);
      await sut.execute();
      expect(alerts.open).not.toHaveBeenCalled();
      expect(alerts.resolve).toHaveBeenCalledWith("queue:q", START);
      expect(alerts.resolve).toHaveBeenCalledWith("queue-redis", START);
    });

    it("dead letters are told once per queue, and again every day", async () => {
      const { sut, alerts, queues, countOpen, mail } = setup();
      queues.registrations.mockReturnValue(
        ["q", "clean"].map((name) => ({ queue: { name } })) as never,
      );
      countOpen.mockResolvedValue({ q: 3 });
      alerts.claimDue.mockResolvedValue([
        {
          key: "dead-letters:q",
          deviceId: null,
          kind: "dead_letters",
          openedAt: START,
          resolvedAt: null,
        },
      ]);
      await sut.execute();
      expect(alerts.open.mock.calls.map(([{ key }]) => key)).toEqual([
        "dead-letters:q",
      ]);
      expect(alerts.resolve).toHaveBeenCalledWith("dead-letters:clean", START);
      expect(alerts.claimDue.mock.calls[0]![2]).toEqual({
        kinds: ["dead_letters"],
        toldBefore: new Date(START.getTime() - 24 * 60 * 60_000),
      });
      expect(mail.send.mock.calls[0]![0].subject).toContain(": q");
    });
  });

  it("a ban is told at once", async () => {
    const { sut, alerts, devices, id } = setup();
    devices.patch(id, { status: "BANNED", statusReason: "banned" });
    await sut.execute();
    expect(alerts.open).toHaveBeenCalledWith(
      {
        key: `connection:${id}`,
        deviceId: id,
        kind: "banned",
        urgent: true,
        notifyAt: START,
      },
      START,
    );
  });

  it("a drop waits, because most of them pass", async () => {
    const { sut, alerts, devices, id } = setup();
    devices.patch(id, {
      status: "CONNECTING",
      statusReason: "connection_lost",
    });
    await sut.execute();
    expect(alerts.open.mock.calls[0]![0]).toMatchObject({
      kind: "disconnected",
      urgent: false,
      notifyAt: new Date(START.getTime() + 5 * 60_000),
    });
  });

  it("only a stable connection ends a problem", async () => {
    const { sut, alerts, devices, id } = setup();
    devices.patch(id, { statusChangedAt: new Date(START.getTime() - 30_000) });
    await sut.execute();
    expect(alerts.resolve).not.toHaveBeenCalledWith(
      `connection:${id}`,
      expect.anything(),
    );

    minutes(1);
    await sut.execute();
    expect(alerts.resolve).toHaveBeenCalledWith(
      `connection:${id}`,
      expect.any(Date),
    );
  });

  it("forgets the problems of a number somebody paused", async () => {
    const { sut, alerts, devices, id } = setup();
    devices.patch(id, { status: "DISCONNECTED", statusReason: "paused" });
    await sut.execute();
    expect(alerts.discard).toHaveBeenCalledWith([
      `connection:${id}`,
      `phone:${id}`,
      `outreach:${id}`,
    ]);
    expect(alerts.open).not.toHaveBeenCalled();
  });

  it("tells the early signs of a connected number, and forgets them", async () => {
    const { sut, alerts, devices, id } = setup();
    devices.patch(id, {
      phoneLastSeenAt: new Date("2026-01-01"),
      outreachPausedUntil: new Date("2026-01-21"),
    });
    await sut.execute();
    expect(alerts.open.mock.calls.map(([{ kind }]) => kind)).toEqual([
      "phone_silent",
      "outreach_paused",
    ]);

    devices.patch(id, { phoneLastSeenAt: START, outreachPausedUntil: null });
    await sut.execute();
    expect(alerts.discard).toHaveBeenCalledWith([`phone:${id}`]);
    expect(alerts.discard).toHaveBeenCalledWith([`outreach:${id}`]);
  });

  it.each(["down", "unauthorized"] as const)(
    "with the connector %s, the saved state of the devices does not count",
    async (health) => {
      const { sut, alerts, devices, gateway, id } = setup();
      devices.patch(id, {
        status: "DISCONNECTED",
        statusReason: "connector_stopped",
      });
      gateway.health = health;
      await sut.execute();
      expect(alerts.open.mock.calls.map(([alert]) => alert)).toEqual([
        {
          key: "connector",
          deviceId: null,
          kind: "connector_down",
          urgent: false,
          notifyAt: new Date(START.getTime() + 2 * 60_000),
        },
      ]);
    },
  );

  it("a connector that keeps crashing is not back after one good check", async () => {
    const { sut, alerts, gateway } = setup();
    const isResolved = () =>
      alerts.resolve.mock.calls.some(([key]) => key === "connector");
    await sut.execute();
    gateway.health = "down";
    minutes(1);
    await sut.execute();
    gateway.health = "up";
    minutes(1);
    await sut.execute();
    expect(isResolved()).toBe(false);
    minutes(1);
    await sut.execute();
    expect(isResolved()).toBe(true);
  });

  describe("the e-mail", () => {
    const due = (overrides: Partial<DueAlert> = {}): DueAlert => ({
      key: "k",
      deviceId: null,
      kind: "banned",
      openedAt: START,
      resolvedAt: null,
      ...overrides,
    });

    it("goes to the operator, and is marked as told", async () => {
      const { sut, alerts, mail, id } = setup();
      const alert = due({ deviceId: id });
      alerts.claimDue.mockResolvedValue([alert]);
      await sut.execute();

      expect(mail.send).toHaveBeenCalledTimes(1);
      const [message] = mail.send.mock.calls[0]!;
      expect(message.to).toBe(TO);
      expect(message.subject).toContain("Atendimento");
      expect(message.text).toContain(`https://app.example.com/devices/${id}`);
      expect(alerts.markTold).toHaveBeenCalledWith(alert, START);
    });

    it("that fails is not marked, does not stop the others, and is not logged", async () => {
      const { sut, alerts, mail, logger, id } = setup();
      const [first, second] = [due({ deviceId: id }), due({ key: "k2" })];
      alerts.claimDue.mockResolvedValue([first, second]);
      mail.send.mockRejectedValueOnce(new Error(`refused: ${TO}`));
      await sut.execute();

      expect(alerts.markTold.mock.calls.map(([alert]) => alert)).toEqual([
        second,
      ]);
      expect(JSON.stringify(logger)).not.toContain(TO);
      expect(
        JSON.stringify([logger.error.mock.calls, logger.info.mock.calls]),
      ).not.toContain(TO);
    });

    it("that hangs does not stop the next checks", async () => {
      const { sut, alerts, mail } = setup();
      alerts.claimDue.mockResolvedValue([due()]);
      mail.send.mockReturnValue(new Promise(() => {}));
      const run = sut.execute();
      await vi.advanceTimersByTimeAsync(15_000);
      await run;
      expect(alerts.markTold).not.toHaveBeenCalled();
    });

    it("about a drop is not sent when the number just came back", async () => {
      const { sut, alerts, mail, id } = setup();
      alerts.claimDue.mockResolvedValue([
        due({ kind: "disconnected", deviceId: id }),
      ]);
      await sut.execute();
      expect(mail.send).not.toHaveBeenCalled();
      expect(alerts.markTold).not.toHaveBeenCalled();
    });

    it("about a drop is not sent when the connector is the cause", async () => {
      const { sut, alerts, devices, gateway, mail, id } = setup();
      devices.patch(id, {
        status: "CONNECTING",
        statusReason: "connection_lost",
      });
      gateway.health = "down";
      alerts.claimDue.mockResolvedValue([
        due({ kind: "disconnected", deviceId: id }),
        due({ key: "connector", kind: "connector_down" }),
        due({
          key: "other",
          kind: "disconnected",
          deviceId: id,
          resolvedAt: START,
        }),
      ]);
      await sut.execute();
      expect(mail.send.mock.calls.map(([{ subject }]) => subject)).toEqual([
        expect.stringContaining("conector"),
        expect.stringContaining("Resolvido"),
      ]);
    });

    it("is not sent for a device that is gone", async () => {
      const { sut, alerts, mail } = setup();
      alerts.claimDue.mockResolvedValue([due({ deviceId: "gone" })]);
      await sut.execute();
      expect(mail.send).not.toHaveBeenCalled();
      expect(alerts.discard).toHaveBeenCalledWith(["k"]);
    });
  });

  it("goes on when the dead letters cannot be counted", async () => {
    const { sut, alerts, gateway, countOpen } = setup();
    countOpen.mockRejectedValue(new Error("timeout"));
    gateway.health = "down";
    await sut.execute();
    expect(alerts.open).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "connector_down" }),
      START,
    );
    expect(alerts.claimDue).toHaveBeenCalled();
  });

  describe("with the database down", () => {
    it("the worker says nothing, because the web process does", async () => {
      const { sut, devices, mail } = setup({ PROCESS_ROLE: "worker" });
      vi.spyOn(devices, "listForAlertsInternal").mockRejectedValue(
        new Error("down"),
      );
      for (let check = 0; check < 3; check++) {
        await sut.execute();
        minutes(2);
      }
      expect(mail.send).not.toHaveBeenCalled();
    });

    const subjects = (mail: ReturnType<typeof mockMailProvider>) =>
      mail.send.mock.calls.map(([{ subject }]) => subject);

    it("tells it once after 2 minutes, and then its end", async () => {
      const { sut, devices, alerts, mail } = setup();
      const read = vi
        .spyOn(devices, "listForAlertsInternal")
        .mockRejectedValue(new Error("refused"));
      await sut.execute();
      minutes(1);
      await sut.execute();
      expect(mail.send).not.toHaveBeenCalled();
      for (let i = 0; i < 5; i++) {
        minutes(1);
        await sut.execute();
      }
      expect(subjects(mail)).toEqual([
        expect.stringContaining("banco de dados"),
      ]);
      expect(alerts.claimDue).not.toHaveBeenCalled();

      read.mockRestore();
      minutes(1);
      await sut.execute();
      await sut.execute();
      expect(subjects(mail)).toHaveLength(2);
      expect(subjects(mail)[1]).toMatch(/resolvido/i);
    });

    it("says nothing about a short failure", async () => {
      const { sut, devices, mail } = setup();
      vi.spyOn(devices, "listForAlertsInternal").mockRejectedValueOnce(
        new Error("refused"),
      );
      await sut.execute();
      minutes(5);
      await sut.execute();
      expect(mail.send).not.toHaveBeenCalled();
    });

    it("tries again when that e-mail fails", async () => {
      const { sut, devices, mail } = setup();
      vi.spyOn(devices, "listForAlertsInternal").mockRejectedValue(
        new Error("refused"),
      );
      mail.send.mockRejectedValueOnce(new Error("offline"));
      for (let i = 0; i <= 4; i++) {
        await sut.execute();
        minutes(1);
      }
      expect(mail.send).toHaveBeenCalledTimes(2);
    });

    it("does not wait forever for an answer", async () => {
      const { sut, devices, alerts } = setup();
      vi.spyOn(devices, "listForAlertsInternal").mockReturnValue(
        new Promise(() => {}),
      );
      const run = sut.execute();
      await vi.advanceTimersByTimeAsync(10_000);
      await run;
      expect(alerts.claimDue).not.toHaveBeenCalled();
    });
  });
});
