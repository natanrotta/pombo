import { describe, expect, it } from "vitest";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { canSendNow, DEVICE_CAPABILITIES } from "./deviceCapabilities";
import {
  filterDevices,
  groupDevicesByType,
  NO_DEVICE_FILTERS,
  type DeviceFilters,
} from "./filterDevices";

const devices = [
  makeWhatsAppDevice({ id: "a", name: "Vendas", identifier: "5548988794027" }),
  makeWhatsAppDevice({ id: "b", status: "QR_PENDING" }),
  makeWhatsAppDevice({ id: "c", status: "BANNED" }),
  makeOfficialDevice({ id: "d", displayPhoneNumber: "+55 11 98888-7777" }),
  makeOfficialDevice({ id: "e", status: "PENDING_WEBHOOK" }),
  makeOfficialDevice({ id: "f", status: "CREDENTIALS_INVALID" }),
  makeInstagramDevice({ id: "g", username: "loja.sp" }),
];
const idsFor = (filters: Partial<DeviceFilters>) =>
  filterDevices(devices, { ...NO_DEVICE_FILTERS, ...filters }).map(
    ({ id }) => id,
  );

describe("filterDevices", () => {
  it("keeps everything with no filter", () => {
    expect(idsFor({})).toHaveLength(7);
  });

  it("splits connected from everything else, pairing included", () => {
    expect(idsFor({ status: "connected" })).toEqual(["a", "d", "g"]);
    expect(idsFor({ status: "disconnected" })).toEqual(["b", "c", "e", "f"]);
  });

  it("keeps one channel", () => {
    expect(idsFor({ channel: "INSTAGRAM" })).toEqual(["g"]);
    expect(idsFor({ channel: "WHATSAPP_OFFICIAL" })).toEqual(["d", "e", "f"]);
  });

  it("finds a name, a number in any punctuation, or an account", () => {
    expect(idsFor({ search: " vendas " })).toEqual(["a", "b", "c"]);
    expect(idsFor({ search: "98888-7777" })).toEqual(["d"]);
    expect(idsFor({ search: "988887777" })).toEqual(["d"]);
    expect(idsFor({ search: "8879 4027" })).toEqual(["a"]);
    expect(idsFor({ search: "@loja" })).toEqual(["g"]);
  });

  it("combines the three", () => {
    expect(
      idsFor({ search: "vendas", channel: "WHATSAPP", status: "disconnected" }),
    ).toEqual(["b", "c"]);
    expect(idsFor({ channel: "INSTAGRAM", status: "disconnected" })).toEqual(
      [],
    );
  });
});

describe("groupDevicesByType", () => {
  it("follows the order of the types and leaves out the empty ones", () => {
    const groups = groupDevicesByType([devices[6], devices[0], devices[6]]);
    expect(
      groups.map(({ type, devices: list }) => [type, list.length]),
    ).toEqual([
      ["WHATSAPP", 1],
      ["INSTAGRAM", 2],
    ]);
  });
});

describe("the devices of every type", () => {
  it("can send in their own statuses", () => {
    expect(devices.filter(canSendNow).map(({ id }) => id)).toEqual([
      "a",
      "d",
      "e",
      "g",
    ]);
  });
});

it("an official device has no webhook about a session", () => {
  expect(DEVICE_CAPABILITIES.WHATSAPP_OFFICIAL.webhooks).toEqual([
    "onReceive",
    "onSend",
    "onMessageStatus",
  ]);
});
