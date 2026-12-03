import { describe, expect, it } from "vitest";
import {
  apiTokenValidators,
  buildApiTokenInput,
  INITIAL_API_TOKEN_FORM,
  type ApiTokenForm,
} from "./apiTokenForm";

const form = (overrides: Partial<ApiTokenForm>): ApiTokenForm => ({
  ...INITIAL_API_TOKEN_FORM,
  ...overrides,
});

describe("apiTokenForm", () => {
  it("starts as the safest token: it reads, and would send only to who wrote", () => {
    expect(INITIAL_API_TOKEN_FORM.scopes).toEqual(["read"]);
    expect(INITIAL_API_TOKEN_FORM.recipientRule).toBe("known");
    expect(INITIAL_API_TOKEN_FORM.allowMediaUrls).toBe(false);
  });

  it("needs a name, a scope and a device", () => {
    expect(apiTokenValidators.name!(" ", form({}))).toBe("required");
    expect(apiTokenValidators.scopes!([], form({}))).toBe("required");
    expect(apiTokenValidators.deviceId!("", form({}))).toBe("required");
    expect(apiTokenValidators.deviceId!("d1", form({}))).toBeNull();
  });

  it("builds the body for one device, with the trimmed name", () => {
    expect(
      buildApiTokenInput(
        form({
          name: " Agente ",
          scopes: ["read", "send"],
          deviceId: "d1",
          recipientRule: "anyone",
          allowMediaUrls: true,
        }),
      ),
    ).toEqual({
      name: "Agente",
      scopes: ["read", "send"],
      deviceIds: ["d1"],
      recipientRule: "anyone",
      allowMediaUrls: true,
    });
  });

  it("ignores the send settings of a token that cannot send", () => {
    expect(
      buildApiTokenInput(
        form({
          name: "Leitor",
          deviceId: "d1",
          recipientRule: "anyone",
          allowMediaUrls: true,
        }),
      ),
    ).toMatchObject({ recipientRule: "known", allowMediaUrls: false });
  });
});
