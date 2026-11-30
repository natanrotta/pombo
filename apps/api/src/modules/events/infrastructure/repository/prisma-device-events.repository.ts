import { injectable } from "tsyringe";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type {
  DeviceEvent,
  EventRange,
  IDeviceEventsRepository,
} from "@modules/events/domain/repository/device-events-repository.interface";

@injectable()
export class PrismaDeviceEventsRepository implements IDeviceEventsRepository {
  async getRange(deviceId: string): Promise<EventRange> {
    try {
      const [stream, first] = await Promise.all([
        prisma.device_event_stream.findUnique({
          where: { device_id: deviceId },
          select: { last_seq: true },
        }),
        prisma.device_event.findFirst({
          where: { device_id: deviceId },
          orderBy: { seq: "asc" },
          select: { seq: true },
        }),
      ]);
      return { firstSeq: first?.seq ?? null, lastSeq: stream?.last_seq ?? 0 };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listAfter(
    deviceId: string,
    seq: number,
    limit: number,
  ): Promise<DeviceEvent[]> {
    try {
      const rows = await prisma.device_event.findMany({
        where: { device_id: deviceId, seq: { gt: seq } },
        orderBy: { seq: "asc" },
        take: limit,
      });
      return rows.map(
        (row) =>
          ({
            deviceId: row.device_id,
            seq: row.seq,
            type: row.type,
            payload: row.payload,
            createdAt: row.created_at,
          }) as DeviceEvent,
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purge(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.device_event.deleteMany({
          where: { created_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
