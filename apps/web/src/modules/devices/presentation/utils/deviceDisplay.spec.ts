import { describe, expect, it } from "vitest";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import {
  connectedSince,
  deviceHandle,
  deviceInitials,
  isPaired,
} from "./deviceDisplay";

describe("deviceHandle", () => {
  it("is the number or the account of each type", () => {
    expect(deviceHandle(makeWhatsAppDevice({ identifier: null }))).toBeNull();
    expect(
      deviceHandle(makeOfficialDevice({ displayPhoneNumber: "+55 11 9999" })),
    ).toBe("+55 11 9999");
    expect(deviceHandle(makeInstagramDevice({ username: "loja" }))).toBe(
      "@loja",
    );
  });
});

describe("connectedSince", () => {
  const at = "2026-12-02T07:50:00.000Z";

  it("is when it went online, only while it is", () => {
    expect(connectedSince(makeWhatsAppDevice({ lastConnectedAt: at }))).toBe(
      at,
    );
    expect(
      connectedSince(
        makeWhatsAppDevice({ status: "DISCONNECTED", lastConnectedAt: at }),
      ),
    ).toBeNull();
    expect(connectedSince(makeOfficialDevice({ statusChangedAt: at }))).toBe(
      at,
    );
    expect(
      connectedSince(makeInstagramDevice({ status: "CREDENTIALS_INVALID" })),
    ).toBeNull();
  });
});

it("deviceInitials takes two letters of the name", () => {
  expect(deviceInitials("Cuidda Web")).toBe("CW");
  expect(deviceInitials("@cuidda.demo")).toBe("CD");
  expect(deviceInitials("recepção")).toBe("R");
});

it("isPaired is a WhatsApp number with a pairing still saved", () => {
  expect(isPaired(makeWhatsAppDevice({ identifier: "5511" }))).toBe(true);
  expect(isPaired(makeWhatsAppDevice({ identifier: null }))).toBe(false);
  expect(
    isPaired(makeWhatsAppDevice({ identifier: "5511", status: "LOGGED_OUT" })),
  ).toBe(false);
  expect(isPaired(makeOfficialDevice())).toBe(false);
});
