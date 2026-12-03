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
    expect(items.map((item) => [item.key, item.group])).toEqual([
      ["number", "identity"],
      ["connection", "account"],
      ["lastConnected", "account"],
    ]);
    const info = byKey(items);
    expect(info.number.value).toBe("Não pareado");
    expect(info.number.isMono).toBe(false);
    expect(info.connection.value).toBe("QR Code");
    expect(info.lastConnected.value).toBe("Nunca conectado");
    expect(items.some((item) => item.copyLabel)).toBe(false);
  });

  it("a paired WhatsApp number shows it formatted, in mono", () => {
    const info = byKey(
      deviceInfo(makeWhatsAppDevice({ identifier: "5511999990000" }), t),
    );
    expect(info.number).toMatchObject({
      label: "Número",
      value: "+55 (11) 99999-0000",
      isMono: true,
      group: "identity",
    });
  });

  it("an official number copies its account and number IDs", () => {
    const items = deviceInfo(makeOfficialDevice(), t);
    expect(items.map((item) => [item.key, item.group])).toEqual([
      ["number", "identity"],
      ["verifiedName", "account"],
      ["quality", "account"],
      ["wabaId", "account"],
      ["phoneNumberId", "account"],
    ]);
    const info = byKey(items);
    expect(info.number.value).toBe("+55 11 99999-0000");
    expect(info.verifiedName.value).toBe("Loja da Ana");
    expect(info.quality.value).toBe("Alta");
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

  it("tells the token and the first webhook elsewhere, not as rows", () => {
    const keys = [
      ...deviceInfo(makeOfficialDevice(), t),
      ...deviceInfo(makeInstagramDevice(), t),
    ].map((item) => item.key);
    expect(keys).not.toContain("tokenExpiresAt");
    expect(keys).not.toContain("firstWebhookAt");
  });

  it("an Instagram account copies its ID", () => {
    const items = deviceInfo(makeInstagramDevice(), t);
    expect(items.map((item) => [item.key, item.group])).toEqual([
      ["username", "identity"],
      ["instagramId", "account"],
      ["api", "account"],
    ]);
    const info = byKey(items);
    expect(info.username.value).toBe("@loja.da.ana");
    expect(info.instagramId).toMatchObject({
      value: "17841400000000001",
      copyLabel: "Copiar o ID da conta",
    });
    expect(info.api.copyLabel).toBeUndefined();
  });

  it("names the Instagram API, with its host as a hint", () => {
    const facebook = byKey(
      deviceInfo(makeInstagramDevice({ api: "FACEBOOK" }), t),
    );
    expect(facebook.api).toMatchObject({
      label: "API da Meta",
      value: "Login do Facebook",
      hint: "graph.facebook.com",
    });
    const instagram = byKey(
      deviceInfo(makeInstagramDevice({ api: "INSTAGRAM" }), t),
    );
    expect(instagram.api).toMatchObject({
      value: "Login do Instagram",
      hint: "graph.instagram.com",
    });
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
      group: "account",
    });
    expect(info.profileAbout).toMatchObject({
      label: "Recado",
      value: "Atendemos das 9h às 18h",
      group: "account",
    });
  });

  it("has no profile rows before the provider was read", () => {
    const keys = deviceInfo(makeWhatsAppDevice(), t).map((item) => item.key);
    expect(keys).not.toContain("profileName");
    expect(keys).not.toContain("profileAbout");
  });
});
