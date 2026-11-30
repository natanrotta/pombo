import { describe, expect, it } from "vitest";
import { MESSAGE_ERROR_REASONS } from "@pingo/shared-types";
import i18n from "@/shared/i18n";
import en from "@/shared/i18n/locales/en/official.json";
import es from "@/shared/i18n/locales/es/official.json";
import ptBR from "@/shared/i18n/locales/pt-BR/official.json";
import { accountErrorText, messageErrorText } from "./metaError";

const t = i18n.getFixedT("pt-BR", "official") as (key: string) => string;

describe("the texts of the errors", () => {
  it.each([
    ["pt-BR", ptBR],
    ["en", en],
    ["es", es],
  ])("%s has one for every reason and every action", (_language, texts) => {
    const errors: Record<string, string> = texts.errors;
    for (const reason of [...MESSAGE_ERROR_REASONS, "generic", "received"]) {
      expect(errors[reason], reason).toBeTruthy();
    }
    expect(Object.keys(errors).sort()).toEqual(Object.keys(ptBR.errors).sort());
    for (const text of Object.values(texts.action)) expect(text).toBeTruthy();
    expect(Object.keys(texts.action).sort()).toEqual([
      "choose_template",
      "open_device",
      "sync_templates",
      "update_token",
    ]);
  });
});

describe("messageErrorText", () => {
  it("says what happened", () => {
    expect(messageErrorText({ reason: "window_closed", code: 131047 }, t)).toBe(
      "A janela de 24h fechou. Só é possível enviar um modelo.",
    );
  });

  it("a reason that this page does not know shows the code", () => {
    const reason = "created_tomorrow" as "unknown_error";
    expect(messageErrorText({ reason, code: 999 }, t)).toBe(
      "Não foi possível enviar. (código 999)",
    );
    expect(messageErrorText({ reason, code: null }, t)).toBe(
      "Não foi possível enviar.",
    );
  });

  it("never says that a received message could not be sent", () => {
    expect(
      messageErrorText({ reason: "unknown_error", code: 1 }, t, true),
    ).toBe("Esta mensagem chegou com um erro.");
    expect(
      messageErrorText({ reason: "unsupported_type", code: 131051 }, t, true),
    ).toBe("Tipo de mensagem não suportado.");
  });
});

describe("accountErrorText", () => {
  it("leaves out what says nothing about an account", () => {
    expect(accountErrorText("auth_invalid", t)).toContain("token");
    expect(accountErrorText("unknown_error", t)).toBeNull();
    expect(accountErrorText("something_new", t)).toBeNull();
    expect(accountErrorText(null, t)).toBeNull();
  });
});
