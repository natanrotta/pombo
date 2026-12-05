import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { RefreshDeviceProfileUseCase } from "@modules/devices/application/use-case/device-profiles";
import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import {
  DEVICE_PROFILE_BATCH,
  DEVICE_PROFILE_LEASE_MS,
  runDeviceProfiles,
} from "./device-profile.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));
vi.mock("@core/http/logger", () => ({ logger: { warn: vi.fn() } }));

describe("runDeviceProfiles", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const refresh = { execute: vi.fn() };
  let profiles: ReturnType<typeof mockDeviceProfilesRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    profiles = mockDeviceProfilesRepository();
    refresh.execute.mockResolvedValue(undefined);
    registry
      .set(DI_TOKENS.DeviceProfilesRepository, profiles)
      .set(RefreshDeviceProfileUseCase, refresh);
  });
  afterEach(() => vi.useRealTimers());

  it("takes a few due refreshes, with a lease, and runs them", async () => {
    profiles.claimPendingInternal.mockResolvedValue([
      { deviceId: "d-1", since: now },
      { deviceId: "d-2", since: null },
    ]);
    await runDeviceProfiles();
    expect(profiles.claimPendingInternal).toHaveBeenCalledExactlyOnceWith(
      new Date(now.getTime() - DEVICE_PROFILE_LEASE_MS),
      now,
      DEVICE_PROFILE_BATCH,
    );
    expect(refresh.execute.mock.calls).toEqual([
      [{ deviceId: "d-1" }],
      [{ deviceId: "d-2" }],
    ]);
    expect(profiles.endInternal).not.toHaveBeenCalled();
  });

  it("a refresh that fails ends with the old profile, and does not stop the others", async () => {
    profiles.claimPendingInternal.mockResolvedValue([
      { deviceId: "d-1", since: now },
      { deviceId: "d-2", since: null },
    ]);
    refresh.execute.mockRejectedValueOnce(new TypeError("offline"));
    await expect(runDeviceProfiles()).resolves.toBeUndefined();
    expect(profiles.endInternal).toHaveBeenCalledExactlyOnceWith("d-1", now);
    expect(refresh.execute).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(
      { deviceId: "d-1", error: "TypeError" },
      expect.any(String),
    );
  });
});
