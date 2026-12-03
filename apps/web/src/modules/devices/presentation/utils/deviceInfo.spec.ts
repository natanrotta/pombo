import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import i18n from "@/shared/i18n";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { deviceInfo } from "./deviceInfo";

const t = i18n.getFixedT("pt-BR", "devices") as TFunction;

const byKey = (items: ReturnType<typeof deviceInfo>) =>
  Object.fromEntries(items.map((item) => [item.key, item]));

describe("deviceInfo", () => {
  it("a WhatsApp number not paired yet says so, and has nothing to copy", () => {
    const items = deviceInfo(makeWhatsAppDevice({ identifier: null }), t);
    expect(items.map((item) => item.key)).toEqual([
      "number",
      "connection",
      "lastConnected",
    ]);
    const info = byKey(items);
    expect(info.number.value).toBe("Não pareado");
    expect(info.connection.value).toBe("QR Code");
    expect(info.lastConnected.value).toBe("Nunca conectado");
    expect(items.some((item) => item.copyLabel)).toBe(false);
  });

  it("an official number copies its account and number IDs", () => {
    const info = byKey(deviceInfo(makeOfficialDevice(), t));
    expect(info.number.value).toBe("+55 11 99999-0000");
    expect(info.verifiedName.value).toBe("Loja da Ana");
    expect(info.quality.value).toBe("Alta");
    expect(info.tokenExpiresAt.value).toBe("Não expira");
    expect(info.wabaId).toMatchObject({
      value: "1001",
      copyLabel: "Copiar o ID da conta",
    });
    expect(info.phoneNumberId).toMatchObject({
      value: "2002",
      copyLabel: "Copiar o ID do número",
    });
  });

  it("an official number with no quality or name shows a dash", () => {
    const info = byKey(
      deviceInfo(
        makeOfficialDevice({ verifiedName: null, qualityRating: null }),
        t,
      ),
    );
    expect(info.verifiedName.value).toBe("—");
    expect(info.quality.value).toBe("—");
  });

  it("an Instagram account copies its ID", () => {
    const info = byKey(deviceInfo(makeInstagramDevice(), t));
    expect(info.username.value).toBe("@loja.da.ana");
    expect(info.instagramId).toMatchObject({
      value: "17841400000000001",
      copyLabel: expect.any(String),
    });
    expect(info.api.copyLabel).toBeUndefined();
  });

  it("shows the profile the provider gave, once it was read", () => {
    const device = makeWhatsAppDevice({
      identifier: "5511999990000",
      profile: {
        name: "Ana Vendas",
        about: "Atendemos das 9h às 18h",
        refreshing: false,
        checkedAt: "2026-12-01T10:00:00.000Z",
      },
    });
    const info = byKey(deviceInfo(device, t));
    expect(info.profileName).toMatchObject({
      label: "Nome no perfil",
      value: "Ana Vendas",
    });
    expect(info.profileAbout).toMatchObject({
      label: "Recado",
      value: "Atendemos das 9h às 18h",
    });
  });
});
