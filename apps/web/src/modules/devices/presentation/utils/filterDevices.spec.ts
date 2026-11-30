import { describe, expect, it } from "vitest";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import { canSendNow, DEVICE_CAPABILITIES } from "./deviceCapabilities";
import { countDevices, filterDevices } from "./filterDevices";

const devices = [
  makeWhatsAppDevice({ id: "a", name: "Vendas" }),
  makeWhatsAppDevice({ id: "b", status: "QR_PENDING" }),
  makeWhatsAppDevice({ id: "c", status: "BANNED" }),
  makeOfficialDevice({ id: "d", identifier: "5511988887777" }),
  makeOfficialDevice({ id: "e", status: "PENDING_WEBHOOK" }),
  makeOfficialDevice({ id: "f", status: "CREDENTIALS_INVALID" }),
];
const idsFor = (...args: [string, Parameters<typeof filterDevices>[2]]) =>
  filterDevices(devices, ...args).map(({ id }) => id);

describe("the devices of both types", () => {
  it("are counted together", () => {
    expect(countDevices(devices)).toEqual({
      total: 6,
      online: 2,
      notOnline: 4,
    });
  });

  it("are filtered together", () => {
    expect(idsFor("", "all")).toHaveLength(6);
    expect(idsFor("", "online")).toEqual(["a", "d"]);
    expect(idsFor("", "pending")).toEqual(["b", "e"]);
    expect(idsFor("", "offline")).toEqual(["c", "f"]);
    expect(idsFor("988887777", "all")).toEqual(["d"]);
    expect(idsFor(" vendas ", "all")).toEqual(["a", "b", "c"]);
  });

  it("can send in their own statuses", () => {
    expect(devices.filter(canSendNow).map(({ id }) => id)).toEqual([
      "a",
      "d",
      "e",
    ]);
  });
});

it("an official device has no webhook about a session", () => {
  expect(DEVICE_CAPABILITIES.WHATSAPP_OFFICIAL.webhooks).toEqual([
    "onReceive",
    "onSend",
    "onMessageStatus",
    "onAlert",
  ]);
});
