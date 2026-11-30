import type { DeviceEventPayloads, DeviceEventType } from "@pingo/shared-types";
import type { Prisma } from "@generated/prisma/client";

/** Postgres tells the workers here, when the transaction commits. The connector
 *  uses the same channel. */
export const DEVICE_EVENTS_CHANNEL = "device_events";

/**
 * Adds an event to a device's log. It MUST be the last thing in the
 * transaction: the lock it takes on the stream is what makes `seq` follow the
 * commit order. The connector does the same (`appendEvent`, in
 * apps/connector/internal/db/events.go): change both together.
 */
export async function appendDeviceEvent<T extends DeviceEventType>(
  tx: Prisma.TransactionClient,
  deviceId: string,
  type: T,
  payload: DeviceEventPayloads[T],
): Promise<void> {
  const [stream] = await tx.$queryRaw<{ last_seq: number }[]>`
    INSERT INTO device_event_stream (device_id, last_seq) VALUES (${deviceId}, 1)
    ON CONFLICT (device_id) DO UPDATE SET last_seq = device_event_stream.last_seq + 1
    RETURNING last_seq`;
  await tx.device_event.create({
    data: {
      device_id: deviceId,
      seq: stream!.last_seq,
      type,
      payload: payload as unknown as Prisma.InputJsonObject,
    },
  });
  await tx.$executeRaw`SELECT pg_notify(${DEVICE_EVENTS_CHANNEL}, ${deviceId})`;
}
