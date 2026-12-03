import type { z } from "zod";
import {
  DEVICE_WEBHOOK_HOOKS,
  WAITING_LIMITS,
  type WaitingSettings,
} from "@pingo/shared-types";
import type {
  RegisterDeviceRequestDTO,
  RenameDeviceRequestDTO,
  RequestPairingCodeRequestDTO,
  UpdateDeviceWebhooksRequestDTO,
} from "@pingo/shared-types";
import {
  RegisterDeviceDTOSchema,
  RenameDeviceDTOSchema,
  RequestPairingCodeDTOSchema,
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

  describe("RenameDeviceDTOSchema", () => {
    it("accepts and trims a name", () => {
      expect(RenameDeviceDTOSchema.parse({ name: "  Loja  " })).toEqual({
        name: "Loja",
      });
    });

    it.each(["", "   ", "x".repeat(101)])("rejects %j", (name) => {
      expect(RenameDeviceDTOSchema.safeParse({ name }).success).toBe(false);
    });

    it("accepts 100 characters", () => {
      const name = "x".repeat(100);
      expect(RenameDeviceDTOSchema.parse({ name }).name).toBe(name);
    });

    it("rejects any other key", () => {
      expect(
        RenameDeviceDTOSchema.safeParse({ name: "Loja", status: "CONNECTED" })
          .success,
      ).toBe(false);
    });
  });

  describe("UpdateDeviceWebhooksDTOSchema", () => {
    it("accepts http(s) URLs for any hook", () => {
      const parsed = UpdateDeviceWebhooksDTOSchema.parse({
        onConnect: "https://hook/connect",
        onSend: "http://hook/send",
        onMention: "https://hook/mention",
      });
      expect(parsed.onMention).toBe("https://hook/mention");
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

    it.each(DEVICE_WEBHOOK_HOOKS)("accepts a URL for %s", (hook) => {
      expect(
        UpdateDeviceWebhooksDTOSchema.parse({ [hook]: "https://hook/x" }),
      ).toEqual({ [hook]: "https://hook/x" });
    });

    it("rejects unknown keys (strict)", () => {
      expect(() =>
        UpdateDeviceWebhooksDTOSchema.parse({ onWhatever: "https://x" }),
      ).toThrow();
    });

    it("rejects the removed onAlert", () => {
      expect(
        UpdateDeviceWebhooksDTOSchema.safeParse({ onAlert: "https://x" })
          .success,
      ).toBe(false);
    });
  });
});

describe.each(["onReceiveSecret", "onWaitingSecret"])("%s", (field) => {
  const parse = (value: unknown) =>
    UpdateDeviceWebhooksDTOSchema.safeParse({ [field]: value });
  const secret = (bytes: number) =>
    `whsec_${Buffer.alloc(bytes, 0xfb).toString("base64")}`;

  it("accepts a Standard Webhooks secret, or null to remove it", () => {
    expect(parse(` ${secret(32)} `).data).toEqual({
      [field]: secret(32),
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

describe("waiting", () => {
  const isValid = (waiting: unknown) =>
    UpdateDeviceWebhooksDTOSchema.safeParse({ waiting }).success;

  it.each(Object.keys(WAITING_LIMITS) as (keyof WaitingSettings)[])(
    "%s stays inside its limits, and is a whole number",
    (field) => {
      const { min, max } = WAITING_LIMITS[field];
      for (const value of [min, max]) {
        expect(isValid({ [field]: value })).toBe(true);
      }
      for (const value of [min - 1, max + 1, min + 0.5, String(min), null]) {
        expect(isValid({ [field]: value })).toBe(false);
      }
    },
  );

  it("is optional, and has no other settings", () => {
    expect(isValid(undefined)).toBe(true);
    expect(isValid({})).toBe(true);
    expect(isValid({ maxChats: 1, interval: 1 })).toBe(false);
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
      z.input<typeof RenameDeviceDTOSchema>
    >().toEqualTypeOf<RenameDeviceRequestDTO>();
    expectTypeOf<
      z.input<typeof UpdateDeviceWebhooksDTOSchema>
    >().toEqualTypeOf<UpdateDeviceWebhooksRequestDTO>();
    expectTypeOf<
      z.input<typeof RequestPairingCodeDTOSchema>
    >().toEqualTypeOf<RequestPairingCodeRequestDTO>();
  });
});
