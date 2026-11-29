import type { z } from "zod";
import type {
  RegisterDeviceRequestDTO,
  RequestPairingCodeRequestDTO,
  UpdateDeviceSettingsRequestDTO,
  UpdateDeviceWebhooksRequestDTO,
} from "@pingo/shared-types";
import {
  RegisterDeviceDTOSchema,
  RequestPairingCodeDTOSchema,
  UpdateDeviceSettingsDTOSchema,
  UpdateDeviceWebhooksDTOSchema,
} from "./device.dto";

describe("device DTOs", () => {
  describe("RegisterDeviceDTOSchema", () => {
    it("accepts and trims a name", () => {
      const parsed = RegisterDeviceDTOSchema.parse({ name: "  my-phone  " });
      expect(parsed.name).toBe("my-phone");
    });

    it("rejects an empty name", () => {
      expect(() => RegisterDeviceDTOSchema.parse({ name: "" })).toThrow();
    });

    it("ignores a webhookUrl (registration is name-only now)", () => {
      const parsed = RegisterDeviceDTOSchema.parse({
        name: "phone",
        webhookUrl: "https://hook.example.com",
      });
      expect(parsed).toEqual({ name: "phone" });
      expect(parsed).not.toHaveProperty("webhookUrl");
    });
  });

  describe("UpdateDeviceWebhooksDTOSchema", () => {
    it("accepts http(s) URLs for any hook", () => {
      const parsed = UpdateDeviceWebhooksDTOSchema.parse({
        onConnect: "https://hook/connect",
        onSend: "http://hook/send",
        onAlert: "https://hook/alert",
      });
      expect(parsed.onAlert).toBe("https://hook/alert");
      expect(parsed.onConnect).toBe("https://hook/connect");
      expect(parsed.onSend).toBe("http://hook/send");
    });

    it("accepts null to clear a hook and an empty object", () => {
      expect(UpdateDeviceWebhooksDTOSchema.parse({ onReceive: null })).toEqual({
        onReceive: null,
      });
      expect(UpdateDeviceWebhooksDTOSchema.parse({})).toEqual({});
    });

    it("rejects a non-url and a non-http(s) scheme", () => {
      expect(() =>
        UpdateDeviceWebhooksDTOSchema.parse({ onConnect: "not-a-url" }),
      ).toThrow();
      expect(() =>
        UpdateDeviceWebhooksDTOSchema.parse({
          onConnect: "ftp://hook/connect",
        }),
      ).toThrow();
    });

    it("rejects unknown keys (strict)", () => {
      expect(() =>
        UpdateDeviceWebhooksDTOSchema.parse({ onWhatever: "https://x" }),
      ).toThrow();
    });
  });
});

describe("onReceiveSecret", () => {
  const parse = (onReceiveSecret: unknown) =>
    UpdateDeviceWebhooksDTOSchema.safeParse({ onReceiveSecret });
  const secret = (bytes: number) =>
    `whsec_${Buffer.alloc(bytes, 0xfb).toString("base64")}`;

  it("accepts a Standard Webhooks secret, or null to remove it", () => {
    expect(parse(` ${secret(32)} `).data).toEqual({
      onReceiveSecret: secret(32),
    });
    expect(parse(secret(24)).success).toBe(true);
    expect(parse(null).success).toBe(true);
  });

  it.each([
    "",
    "whsec_",
    "not-a-secret",
    secret(32).replace("whsec_", ""),
    secret(23),
    secret(65),
    // base64url and a cut secret: both would sign with the wrong key.
    secret(32).replaceAll("+", "-").replaceAll("/", "_"),
    secret(32).slice(0, -2),
  ])("refuses %j", (value) => {
    expect(parse(value).success).toBe(false);
  });
});

describe("UpdateDeviceSettingsDTOSchema", () => {
  it("accepts only a real boolean, and nothing else", () => {
    expect(
      UpdateDeviceSettingsDTOSchema.parse({ requireApproval: true }),
    ).toEqual({ requireApproval: true });
    for (const body of [
      {},
      { requireApproval: "false" },
      { requireApproval: true, status: "CONNECTED" },
    ]) {
      expect(UpdateDeviceSettingsDTOSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("RequestPairingCodeDTOSchema", () => {
  it("keeps only the digits", () => {
    expect(
      RequestPairingCodeDTOSchema.parse({ phone: "+55 (11) 99999-0000" }),
    ).toEqual({ phone: "5511999990000" });
  });

  it.each(["", "abc", "1234567", "1".repeat(16)])("rejects %j", (phone) => {
    expect(RequestPairingCodeDTOSchema.safeParse({ phone }).success).toBe(
      false,
    );
  });
});

describe("device request DTOs ↔ @pingo/shared-types", () => {
  it("accept exactly the body the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`: a schema that drifts from
    // the contract the web client sends breaks the build.
    expectTypeOf<
      z.input<typeof RegisterDeviceDTOSchema>
    >().toEqualTypeOf<RegisterDeviceRequestDTO>();
    expectTypeOf<
      z.input<typeof UpdateDeviceWebhooksDTOSchema>
    >().toEqualTypeOf<UpdateDeviceWebhooksRequestDTO>();
    expectTypeOf<
      z.input<typeof UpdateDeviceSettingsDTOSchema>
    >().toEqualTypeOf<UpdateDeviceSettingsRequestDTO>();
    expectTypeOf<
      z.input<typeof RequestPairingCodeDTOSchema>
    >().toEqualTypeOf<RequestPairingCodeRequestDTO>();
  });
});
