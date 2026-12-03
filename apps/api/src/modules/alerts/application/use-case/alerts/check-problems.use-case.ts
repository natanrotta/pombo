import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { renderProblemEmail } from "@modules/alerts/application/service/problem-email.template";
import type {
  DueAlert,
  IAlertsRepository,
} from "@modules/alerts/domain/repository/alerts-repository.interface";
import {
  connectionState,
  isOutreachPaused,
  isPhoneSilent,
  isQueueStalled,
  isTokenExpiring,
  officialProblem,
  type ProblemKind,
} from "@modules/alerts/domain/value-object/problem";
import type { Device } from "@modules/devices/domain/entity/device.entity";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type {
  AnyDevice,
  OfficialDevice,
} from "@modules/devices/domain/entity/official-device.entity";
import type { InstagramDevice } from "@modules/devices/domain/entity/instagram-device.entity";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IMailProvider } from "@shared/provider/mail-provider.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

const MINUTE_MS = 60_000;
/** A deploy restarts the connector or the database for less than this. */
const SERVICE_GRACE_MS = 2 * MINUTE_MS;
/** A connection shorter than this does not end a problem: it may be flapping. */
const STABLE_MS = MINUTE_MS;
/** The same, for an official one. Meta's health check can say that a number is
 *  fine, and the next message can be refused again. */
const OFFICIAL_STABLE_MS = 60 * MINUTE_MS;
const RETRY_MS = 2 * MINUTE_MS;
const DATABASE_TIMEOUT_MS = 10_000;
/** One e-mail that hangs must not stop every check after it. */
const MAIL_TIMEOUT_MS = 15_000;

/** A job that waits this long is not a peak any more. */
const QUEUE_LIMIT_MS = 5 * MINUTE_MS;
/** Somebody has to deal with these, so they are not told only once. */
const REMIND: ProblemKind[] = ["dead_letters"];
const REMIND_EVERY_MS = 24 * 60 * MINUTE_MS;

const CONNECTOR_KEY = "connector";
const REDIS_KEY = "queue-redis";
const queueKey = (name: string) => `queue:${name}`;
const deadLettersKey = (name: string) => `dead-letters:${name}`;
const qualityKey = (id: string) => `quality:${id}`;
const connectionKey = (id: string) => `connection:${id}`;
const phoneKey = (id: string) => `phone:${id}`;
const outreachKey = (id: string) => `outreach:${id}`;
const tokenKey = (id: string) => `token:${id}`;

/**
 * Compares how things are now with the open problems, and e-mails the operator
 * about what changed. It looks at the state, not at the events, so a restart
 * misses nothing. Use one instance for every run: the database cannot remember
 * its own failures.
 */
@injectable()
export class CheckProblemsUseCase {
  /** When the connector started to answer, in a row of good checks. */
  private connectorUpSince: number | null = null;

  private databaseOutage: {
    openedAt: Date;
    told: boolean;
    nextAttempt: number;
  } | null = null;

  constructor(
    @inject(DI_TOKENS.AlertsRepository)
    private readonly alerts: IAlertsRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
    @inject(DI_TOKENS.DeadLettersRepository)
    private readonly deadLetters: IDeadLettersRepository,
    @inject(DI_TOKENS.MailProvider)
    private readonly mail: IMailProvider,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(): Promise<void> {
    if (!this.config.ALERT_EMAIL_TO) return;

    const devices = await this.readDevices();
    const now = new Date();
    if (devices === null) return this.databaseFailed(now);
    await this.databaseAnswered(now);

    for (const device of devices) {
      if (device.type !== "WHATSAPP") await this.checkOfficial(device, now);
    }
    await this.checkQueues(now);
    const isUp = this.config.WHATSAPP_ENABLED
      ? await this.checkConnector(devices, now)
      : false;
    await this.tell(devices, isUp, now);
  }

  private async checkConnector(
    devices: AnyDevice[],
    now: Date,
  ): Promise<boolean> {
    const isUp = (await this.gateway.checkHealth()) === "up";
    if (isUp) {
      this.connectorUpSince ??= now.getTime();
      // One that keeps crashing also answers for a while.
      if (now.getTime() - this.connectorUpSince >= STABLE_MS) {
        await this.alerts.resolve(CONNECTOR_KEY, now);
      }
      for (const device of devices) {
        if (device.type === "WHATSAPP") await this.checkDevice(device, now);
      }
    } else {
      this.connectorUpSince = null;
      // The devices only show what the connector saved last.
      await this.alerts.open(
        {
          key: CONNECTOR_KEY,
          deviceId: null,
          kind: "connector_down",
          urgent: false,
          notifyAt: new Date(now.getTime() + SERVICE_GRACE_MS),
        },
        now,
      );
    }
    return isUp;
  }

  /** An official number or an Instagram account: Meta tells their state. */
  private async checkOfficial(
    device: OfficialDevice | InstagramDevice,
    now: Date,
  ): Promise<void> {
    const json = device.toJSON();
    const { id, statusChangedAt } = json;
    const kind = officialProblem(json);
    if (kind) {
      await this.alerts.open(
        {
          key: connectionKey(id),
          deviceId: id,
          kind,
          urgent: true,
          notifyAt: now,
        },
        now,
      );
    } else if (
      now.getTime() - Date.parse(statusChangedAt) >=
      OFFICIAL_STABLE_MS
    ) {
      await this.alerts.resolve(connectionKey(id), now);
    }
    await this.checkSign(
      tokenKey(id),
      id,
      "token_expiring",
      isTokenExpiring(json, now.getTime()),
      now,
    );
    if (json.type === "INSTAGRAM") return;
    await this.checkSign(
      qualityKey(id),
      id,
      "official_quality",
      json.qualityRating === "RED",
      now,
    );
  }

  private async checkQueues(now: Date): Promise<void> {
    const later = new Date(now.getTime() + SERVICE_GRACE_MS);
    const statuses = await this.queues.getStatuses();
    await this.checkService(REDIS_KEY, "queue_down", !statuses, later, now);
    for (const status of statuses ?? []) {
      await this.checkService(
        queueKey(status.name),
        "queue_stalled",
        isQueueStalled(status, QUEUE_LIMIT_MS),
        later,
        now,
      );
    }
    // The rest of the check must not depend on this one.
    const open = await this.deadLetters.countOpen().catch(() => null);
    if (!open) return;
    for (const { queue } of this.queues.registrations()) {
      await this.checkService(
        deadLettersKey(queue.name),
        "dead_letters",
        (open[queue.name] ?? 0) > 0,
        now,
        now,
      );
    }
  }

  private async checkService(
    key: string,
    kind: ProblemKind,
    isOn: boolean,
    notifyAt: Date,
    now: Date,
  ): Promise<void> {
    if (!isOn) return this.alerts.resolve(key, now);
    await this.alerts.open(
      { key, deviceId: null, kind, urgent: false, notifyAt },
      now,
    );
  }

  private async checkDevice(device: Device, now: Date): Promise<void> {
    const { id } = device;
    const state = device.toJSON();
    const connection = connectionState(state);

    switch (connection.state) {
      case "unchanged":
        return;
      case "ignored":
        return this.alerts.discard([
          connectionKey(id),
          phoneKey(id),
          outreachKey(id),
        ]);
      case "problem":
        return this.alerts.open(
          {
            key: connectionKey(id),
            deviceId: id,
            kind: connection.kind,
            urgent: connection.urgent,
            notifyAt: connection.urgent
              ? now
              : new Date(
                  now.getTime() +
                    this.config.ALERT_DISCONNECTED_MINUTES * MINUTE_MS,
                ),
          },
          now,
        );
      case "ok":
        break;
    }

    const since = state.statusChangedAt ? Date.parse(state.statusChangedAt) : 0;
    if (now.getTime() - since >= STABLE_MS) {
      await this.alerts.resolve(connectionKey(id), now);
    }
    await this.checkSign(
      phoneKey(id),
      id,
      "phone_silent",
      isPhoneSilent(state, now.getTime()),
      now,
    );
    await this.checkSign(
      outreachKey(id),
      id,
      "outreach_paused",
      isOutreachPaused(state, now.getTime()),
      now,
    );
  }

  /** An early sign: the number still works, so its end is not worth an e-mail. */
  private async checkSign(
    key: string,
    deviceId: string,
    kind:
      | "phone_silent"
      | "outreach_paused"
      | "official_quality"
      | "token_expiring",
    isOn: boolean,
    now: Date,
  ): Promise<void> {
    if (!isOn) return this.alerts.discard([key]);
    await this.alerts.open(
      { key, deviceId, kind, urgent: true, notifyAt: now },
      now,
    );
  }

  private async tell(
    devices: AnyDevice[],
    isConnectorUp: boolean,
    now: Date,
  ): Promise<void> {
    const due = await this.alerts.claimDue(
      now,
      new Date(now.getTime() + RETRY_MS),
      {
        kinds: REMIND,
        toldBefore: new Date(now.getTime() - REMIND_EVERY_MS),
      },
    );
    for (const alert of due) {
      const device =
        devices.find(({ id }) => id === alert.deviceId)?.toJSON() ?? null;
      if (alert.deviceId !== null && device === null) {
        await this.alerts.discard([alert.key]); // deleted or never paired again
        continue;
      }
      // A drop is not worth an e-mail when the connector is the cause, or when
      // the number just came back. If it is still down at the end of the lease,
      // it is told then.
      if (
        alert.kind === "disconnected" &&
        alert.resolvedAt === null &&
        (!isConnectorUp || device?.status === "CONNECTED")
      ) {
        continue;
      }
      if (await this.send(alert, device)) {
        await this.alerts.markTold(alert, now);
      }
    }
  }

  /** `null` when the database does not answer. */
  private async readDevices(): Promise<AnyDevice[] | null> {
    try {
      return await withTimeout(
        this.devicesRepository.listForAlertsInternal(),
        DATABASE_TIMEOUT_MS,
      );
    } catch {
      return null;
    }
  }

  private async databaseFailed(now: Date): Promise<void> {
    // The database is what keeps two processes from telling the same problem.
    if (this.config.PROCESS_ROLE === "worker") return;
    const time = now.getTime();
    const outage = (this.databaseOutage ??= {
      openedAt: now,
      told: false,
      nextAttempt: time + SERVICE_GRACE_MS,
    });
    if (outage.told || time < outage.nextAttempt) return;
    outage.nextAttempt = time + RETRY_MS;
    outage.told = await this.sendDatabase(outage.openedAt, null);
  }

  private async databaseAnswered(now: Date): Promise<void> {
    const outage = this.databaseOutage;
    if (!outage) return;
    if (outage.told) {
      if (now.getTime() < outage.nextAttempt) return;
      outage.nextAttempt = now.getTime() + RETRY_MS;
      if (!(await this.sendDatabase(outage.openedAt, now))) return;
    }
    this.databaseOutage = null;
  }

  private sendDatabase(
    openedAt: Date,
    resolvedAt: Date | null,
  ): Promise<boolean> {
    return this.send(
      {
        key: "database",
        deviceId: null,
        kind: "database_down",
        openedAt,
        resolvedAt,
      },
      null,
    );
  }

  private async send(
    alert: DueAlert,
    device: ReturnType<AnyDevice["toJSON"]> | null,
  ): Promise<boolean> {
    const { key, kind, openedAt, resolvedAt } = alert;
    const isQueue = kind === "queue_stalled" || kind === "dead_letters";
    try {
      const email = renderProblemEmail({
        kind,
        openedAt,
        resolvedAt,
        device,
        queue: isQueue ? key.slice(key.indexOf(":") + 1) : null,
        frontendUrl: this.config.FRONTEND_URL.replace(/\/$/, ""),
      });
      await withTimeout(
        this.mail.send({ to: this.config.ALERT_EMAIL_TO!, ...email }),
        MAIL_TIMEOUT_MS,
      );
      this.logger.info(
        { kind, deviceId: alert.deviceId, resolved: resolvedAt !== null },
        "alert e-mail sent",
      );
      return true;
    } catch (error) {
      // Only its name: a message could carry the address.
      this.logger.error(
        {
          kind,
          deviceId: alert.deviceId,
          error: error instanceof Error ? error.name : "unknown",
        },
        "could not send an alert e-mail; it will be tried again",
      );
      return false;
    }
  }
}

/** Rejects if `work` takes too long. It cannot cancel it, only stop waiting. */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
