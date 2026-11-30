import { inject, injectable } from "tsyringe";
import type { DeviceEventPayloads, WaitingSettings } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type {
  IRepliesRepository,
  UnannouncedSummary,
} from "@modules/replies/domain/repository/replies-repository.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const MINUTE_MS = 60_000;
/** After it connects, WhatsApp still delivers what happened meanwhile, such as
 *  the answers the owner typed on the phone. */
const SETTLE_MS = MINUTE_MS;

/**
 * Calls the agent of each device once for many chats. A device that cannot send
 * waits: its answers could not leave, and what it knows may be out of date.
 */
@injectable()
export class AnnounceWaitingChatsUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.RepliesRepository)
    private readonly replies: IRepliesRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(): Promise<void> {
    const devices = await this.devicesRepository.listWaitingInternal(
      new Date(Date.now() - SETTLE_MS),
    );
    for (const { id, type, waitingSince: since, waiting } of devices) {
      if (!since) continue;
      const now = new Date();
      try {
        await this.replies.announce(id, { type, since, now }, (summary) =>
          decide(summary, waiting, now),
        );
      } catch (error) {
        // One device must not stop the others.
        this.logger.error(
          {
            deviceId: id,
            message: error instanceof Error ? error.message : String(error),
          },
          "could not check the chats that wait for an answer",
        );
      }
    }
  }
}

function decide(
  { chats, waitingSince }: UnannouncedSummary,
  { maxChats, maxWaitMinutes }: WaitingSettings,
  now: Date,
): DeviceEventPayloads["chats.waiting"] | null {
  const waited = now.getTime() - waitingSince.getTime();
  const reason =
    chats >= maxChats
      ? "chat_limit"
      : waited >= maxWaitMinutes * MINUTE_MS
        ? "wait_time"
        : null;
  return reason && { reason, chats, waitingSince: waitingSince.toISOString() };
}
