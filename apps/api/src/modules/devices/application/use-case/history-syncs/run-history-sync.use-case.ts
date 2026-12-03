import { inject, injectable } from "tsyringe";
import { HISTORY_SYNC_DAYS } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import type { HistorySyncWork } from "@modules/devices/domain/value-object/history-sync";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** What the phone is asked for at a time (whatsmeow's recommendation). */
export const HISTORY_REQUEST_COUNT = 50;
/** Requests per chat at most: 500 messages reach back far enough for most. */
export const HISTORY_ROUNDS_PER_CHAT = 10;
/** Between two requests: the phone answers in the meantime, and WhatsApp sees
 *  no burst. */
export const HISTORY_PACE_MS = 3000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The session cannot be reached: no later chat would do better. */
const UNREACHABLE: readonly string[] = [
  ErrorCodes.DEVICE_OFFLINE,
  ErrorCodes.CONNECTOR_UNAVAILABLE,
  ErrorCodes.WA_GATEWAY_DISABLED,
];

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The job of a "sync now". Chat by chat, it asks the phone for what came before
 * the oldest stored message, until it reaches `HISTORY_SYNC_DAYS` or the phone
 * has nothing older. The connector stores what the phone answers. `done`
 * counts the chats, so a job that dies goes on from there, and a cancel stops
 * it before the next chat.
 */
@injectable()
export class RunHistorySyncUseCase {
  constructor(
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async execute({ syncId }: HistorySyncWork): Promise<void> {
    const sync = await this.historySyncs.findInternal(syncId);
    if (!sync?.isActive || sync.trigger !== "MANUAL") return;

    const device = await this.devicesRepository.findByIdInternal(sync.deviceId);
    if (!device || device.type !== "WHATSAPP" || !device.isConnected) {
      await this.unavailable(syncId);
      return;
    }
    const now = new Date();
    if (!(await this.historySyncs.startInternal(syncId, now))) return;

    const chats = await this.historySyncs.listChatsInternal(device.id);
    const total = chats.length;
    let done = Math.min(sync.done, total);
    if (!(await this.historySyncs.progressInternal(syncId, { done, total }))) {
      return;
    }
    const cutoff = now.getTime() - HISTORY_SYNC_DAYS * DAY_MS;
    for (const chat of chats.slice(done)) {
      try {
        await this.importChat(device.id, chat.jid, cutoff);
      } catch (error) {
        if (error instanceof AppError && UNREACHABLE.includes(error.code)) {
          await this.unavailable(syncId);
          return;
        }
        throw error; // retried by the queue, from `done`
      }
      done += 1;
      // False once it was canceled.
      if (
        !(await this.historySyncs.progressInternal(syncId, { done, total }))
      ) {
        return;
      }
    }
    await this.historySyncs.finishInternal(syncId, "DONE", null, new Date());
  }

  private async importChat(
    deviceId: string,
    chatJid: string,
    cutoff: number,
  ): Promise<void> {
    let previous: number | null = null;
    for (let round = 0; round < HISTORY_ROUNDS_PER_CHAT; round += 1) {
      const { requested, oldestAt } = await this.gateway.requestHistory(
        deviceId,
        chatJid,
        HISTORY_REQUEST_COUNT,
      );
      // Nothing to start from, old enough, or the phone sent nothing older.
      if (!requested || !oldestAt) return;
      const oldest = oldestAt.getTime();
      if (oldest < cutoff || oldest === previous) return;
      previous = oldest;
      await wait(HISTORY_PACE_MS);
    }
  }

  private async unavailable(syncId: string): Promise<void> {
    await this.historySyncs.finishInternal(
      syncId,
      "FAILED",
      ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
      new Date(),
    );
  }
}
