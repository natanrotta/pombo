import { inject, injectable } from "tsyringe";
import type { DeviceEventDTO, DeviceUpdatesDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { GetUpdatesQuery } from "@modules/events/application/dto/device-updates.dto";
import type {
  DeviceEvent,
  IDeviceEventsRepository,
} from "@modules/events/domain/repository/device-events-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const POLL_INTERVAL_MS = 1000;

/**
 * What happened on a device after a cursor. The caller keeps the cursor, so any
 * number of readers can follow the same device at their own pace.
 *
 * Without a cursor it returns the latest events: a new reader wants to know
 * where things stand, not to replay a week.
 */
@injectable()
export class GetDeviceUpdatesUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.DeviceEventsRepository)
    private readonly events: IDeviceEventsRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
  ) {}

  /** `signal` ends the wait when the caller gives up. */
  async execute(
    accountId: string,
    deviceId: string,
    query: GetUpdatesQuery,
    signal?: AbortSignal,
  ): Promise<DeviceUpdatesDTO> {
    const device = await this.devicesRepository.findById(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    const { firstSeq, lastSeq } = await this.events.getRange(device.id);
    // A cursor ahead of the log comes from somewhere else (another device, a
    // restored backup). Trusting it would hide every event until the log caught
    // up, so it is treated as lost.
    const isLost = query.cursor !== undefined && query.cursor > lastSeq;
    const oldestCursor = (firstSeq ?? lastSeq + 1) - 1;
    const requested =
      query.cursor === undefined || isLost
        ? lastSeq - query.limit
        : query.cursor;
    const cursor = Math.max(requested, oldestCursor, 0);
    const gap =
      isLost || (query.cursor !== undefined && query.cursor < oldestCursor);

    const found = await this.waitForEvents(
      device.id,
      cursor,
      query.limit + 1,
      // A gap is news in itself: answer now.
      gap ? 0 : query.waitSeconds,
      signal,
    );
    const page = found.slice(0, query.limit);
    return {
      events: await this.withMessages(device.id, page),
      cursor: page.at(-1)?.seq ?? cursor,
      hasMore: found.length > query.limit,
      gap,
    };
  }

  private async waitForEvents(
    deviceId: string,
    cursor: number,
    limit: number,
    waitSeconds: number,
    signal?: AbortSignal,
  ): Promise<DeviceEvent[]> {
    const deadline = Date.now() + waitSeconds * 1000;
    for (;;) {
      const found = await this.events.listAfter(deviceId, cursor, limit);
      const left = deadline - Date.now();
      if (found.length > 0 || left <= 0 || signal?.aborted) return found;
      await sleep(Math.min(POLL_INTERVAL_MS, left));
    }
  }

  private async withMessages(
    deviceId: string,
    events: DeviceEvent[],
  ): Promise<DeviceEventDTO[]> {
    const ids = events.flatMap((event) =>
      "messageId" in event.payload ? [event.payload.messageId] : [],
    );
    const messages = new Map(
      (await this.conversations.findMessages(deviceId, ids)).map((message) => [
        message.id,
        message.toJSON(),
      ]),
    );
    return events.map(
      ({ seq, type, payload, createdAt }) =>
        ({
          seq,
          type,
          payload,
          ...("messageId" in payload
            ? { message: messages.get(payload.messageId) ?? null }
            : {}),
          createdAt: createdAt.toISOString(),
        }) as DeviceEventDTO,
    );
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    // unref: a waiting reader must not hold back a shutdown.
    setTimeout(resolve, ms).unref();
  });
