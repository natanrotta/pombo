import type { Request, Response } from "express";
import { ErrorCodes } from "@shared/error/error-codes";
import { deviceOf, requireDevice } from "./require-device.middleware";

const devices = { findRef: vi.fn() };

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => devices) },
}));

const run = async (feature?: Parameters<typeof requireDevice>[0]) => {
  const req = {
    params: { deviceId: "d1" },
    apiAuth: { accountId: "acc-1", scopes: ["read"], deviceIds: [] },
  } as unknown as Request;
  const res = { locals: {} } as unknown as Response;
  const next = vi.fn();
  await requireDevice(feature)(req, res, next);
  return { res, next };
};

describe("requireDevice", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads a device of the token's account, of any type", async () => {
    devices.findRef.mockResolvedValue({ id: "d1", type: "INSTAGRAM" });
    const { res, next } = await run();
    expect(devices.findRef).toHaveBeenCalledWith("acc-1", "d1");
    expect(next).toHaveBeenCalledWith();
    expect(deviceOf(res)).toEqual({ id: "d1", type: "INSTAGRAM" });
  });

  it("does not find a device of another account", async () => {
    devices.findRef.mockResolvedValue(null);
    const { next } = await run();
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: ErrorCodes.DEVICE_NOT_FOUND }),
    );
  });

  it.each([
    ["WHATSAPP", "templates"],
    ["WHATSAPP_OFFICIAL", "comments"],
    ["INSTAGRAM", "templates"],
  ] as const)("refuses a %s device for %s", async (type, feature) => {
    devices.findRef.mockResolvedValue({ id: "d1", type });
    const { next } = await run(feature);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED }),
    );
  });

  it("lets through a channel that has the feature", async () => {
    devices.findRef.mockResolvedValue({ id: "d1", type: "WHATSAPP_OFFICIAL" });
    const { next } = await run("templates");
    expect(next).toHaveBeenCalledWith();
  });

  it("is a mistake to read a device no middleware loaded", () => {
    expect(() => deviceOf({ locals: {} } as unknown as Response)).toThrow();
  });
});
