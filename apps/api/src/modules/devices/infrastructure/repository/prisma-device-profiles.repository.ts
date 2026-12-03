import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import { Prisma } from "@generated/prisma/client";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import type {
  DeviceProfileWork,
  SavedDeviceProfile,
} from "@modules/devices/domain/value-object/device-profile";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

/**
 * A refresh is due when it was asked for, or when the device connected after
 * the last one: the unofficial ones at each connection of the session, the
 * official and Instagram ones when they became usable. The same predicate for
 * the sweep and for `stateInternal`.
 */
const DUE = Prisma.raw(`(
  d.profile_requested_at IS NOT NULL
  OR EXISTS (
    SELECT 1 FROM device_whatsapp w
    WHERE w.device_id = d.id AND w.status = 'CONNECTED'
      AND (d.profile_checked_at IS NULL
        OR d.profile_checked_at < w.last_connected_at))
  OR EXISTS (
    SELECT 1 FROM device_whatsapp_official o
    WHERE o.device_id = d.id AND o.status IN ('PENDING_WEBHOOK', 'ACTIVE')
      AND (d.profile_checked_at IS NULL
        OR d.profile_checked_at < o.status_changed_at))
  OR EXISTS (
    SELECT 1 FROM device_instagram i
    WHERE i.device_id = d.id AND i.status IN ('PENDING_WEBHOOK', 'ACTIVE')
      AND (d.profile_checked_at IS NULL
        OR d.profile_checked_at < i.status_changed_at)))`);

@injectable()
export class PrismaDeviceProfilesRepository implements IDeviceProfilesRepository {
  request(accountId: string, deviceId: string, now: Date): Promise<boolean> {
    return run(async () => {
      // Claimed now: the use case tells a worker at once, and the sweep only
      // takes it again if that job is lost.
      const { count } = await prisma.device.updateMany({
        where: { id: deviceId, account_id: accountId },
        data: { profile_requested_at: now, profile_claimed_at: now },
      });
      return count > 0;
    });
  }

  findAvatarKey(accountId: string, deviceId: string): Promise<string | null> {
    return run(async () => {
      const row = await prisma.device.findFirst({
        where: { id: deviceId, account_id: accountId },
        select: { avatar_key: true },
      });
      return row?.avatar_key ?? null;
    });
  }

  saveUploadedAvatar(
    accountId: string,
    deviceId: string,
    avatarKey: string,
    now: Date,
  ): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.device.updateMany({
        where: { id: deviceId, account_id: accountId },
        data: { avatar_key: avatarKey, avatar_uploaded_at: now },
      });
      return count > 0;
    });
  }

  claimPendingInternal(
    overdueBefore: Date,
    now: Date,
    limit: number,
  ): Promise<{ deviceId: string; since: Date | null }[]> {
    return run(async () => {
      const rows = await prisma.$queryRaw<
        { id: string; profile_requested_at: Date | null }[]
      >`
        UPDATE device SET profile_claimed_at = ${now}
        WHERE id IN (
          SELECT d.id FROM device d
          WHERE ${DUE}
            AND (d.profile_claimed_at IS NULL
              OR d.profile_claimed_at < ${overdueBefore})
          ORDER BY d.profile_requested_at NULLS LAST, d.id
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id, profile_requested_at`;
      return rows.map((row) => ({
        deviceId: row.id,
        since: row.profile_requested_at,
      }));
    });
  }

  saveInternal(
    deviceId: string,
    profile: SavedDeviceProfile | null,
    now: Date,
  ): Promise<boolean> {
    return run(() =>
      prisma.$transaction(async (tx) => {
        const device = await tx.device.findUnique({
          where: { id: deviceId },
          select: { type: true },
        });
        if (!device) return false;
        await tx.device.update({
          where: { id: deviceId },
          data: {
            profile_requested_at: null,
            profile_claimed_at: null,
            profile_checked_at: now,
            ...(profile && {
              profile_name: profile.name,
              profile_about: profile.about,
            }),
          },
        });
        // Its own statement, guarded by the row: a photo the user uploaded,
        // even while this refresh ran, is never replaced.
        let photoKept = true;
        if (profile && profile.avatarKey !== undefined) {
          const { count } = await tx.device.updateMany({
            where: { id: deviceId, avatar_uploaded_at: null },
            data: { avatar_key: profile.avatarKey },
          });
          photoKept = count > 0 || profile.avatarKey === null;
        }
        const handle = profile?.handle;
        if (!handle) return photoKept;
        switch (device.type) {
          case "WHATSAPP":
            await tx.device.update({
              where: { id: deviceId },
              data: { identifier: handle },
            });
            break;
          case "WHATSAPP_OFFICIAL":
            await tx.device_whatsapp_official.updateMany({
              where: { device_id: deviceId },
              data: {
                display_phone_number: handle,
                ...(profile.name && { verified_name: profile.name }),
              },
            });
            break;
          case "INSTAGRAM":
            await tx.device_instagram.updateMany({
              where: { device_id: deviceId },
              data: { username: handle },
            });
            break;
        }
        return photoKept;
      }),
    );
  }

  async failInternal(failure: QueueFailure<DeviceProfileWork>): Promise<void> {
    await run(() =>
      prisma.$transaction(async (tx) => {
        const isNew = await recordDeadLetter(tx, failure);
        if (!isNew || !failure.work) return;
        // Ended: the old profile stays, and the next connection tries again.
        await tx.device.updateMany({
          where: { id: failure.work.deviceId },
          data: {
            profile_requested_at: null,
            profile_claimed_at: null,
            profile_checked_at: failure.failedAt,
          },
        });
      }),
    );
  }

  reopenInternal(deviceId: string, now: Date): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.device.updateMany({
        where: { id: deviceId },
        data: { profile_requested_at: now, profile_claimed_at: null },
      });
      return count > 0;
    });
  }

  stateInternal(deviceId: string): Promise<WorkState> {
    return run(async () => {
      const [row] = await prisma.$queryRaw<{ due: boolean }[]>`
        SELECT ${DUE} AS due FROM device d WHERE d.id = ${deviceId}`;
      if (!row) return "gone";
      return row.due ? "pending" : "done";
    });
  }
}
