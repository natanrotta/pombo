import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";

/** Every method a spy; a device exists, and has no photo, unless told. */
export const mockDeviceProfilesRepository = () => ({
  request: vi
    .fn<IDeviceProfilesRepository["request"]>()
    .mockResolvedValue(true),
  findAvatarKey: vi
    .fn<IDeviceProfilesRepository["findAvatarKey"]>()
    .mockResolvedValue(null),
  saveUploadedAvatar: vi
    .fn<IDeviceProfilesRepository["saveUploadedAvatar"]>()
    .mockResolvedValue(true),
  claimPendingInternal: vi
    .fn<IDeviceProfilesRepository["claimPendingInternal"]>()
    .mockResolvedValue([]),
  saveInternal: vi
    .fn<IDeviceProfilesRepository["saveInternal"]>()
    .mockResolvedValue(true),
  failInternal: vi
    .fn<IDeviceProfilesRepository["failInternal"]>()
    .mockResolvedValue(undefined),
  reopenInternal: vi
    .fn<IDeviceProfilesRepository["reopenInternal"]>()
    .mockResolvedValue(true),
  stateInternal: vi
    .fn<IDeviceProfilesRepository["stateInternal"]>()
    .mockResolvedValue("done"),
});
