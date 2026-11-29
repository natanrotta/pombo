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
const recipientsError = (recipients: string) =>
  apiTokenValidators.recipients!(
    recipients,
    form({ scopes: ["send"], recipients }),
  );

describe("apiTokenForm", () => {
  it("starts as a token that can only read", () => {
    expect(INITIAL_API_TOKEN_FORM.scopes).toEqual(["read"]);
    expect(INITIAL_API_TOKEN_FORM.allowMediaUrls).toBe(false);
  });

  it("needs a name and a scope", () => {
    expect(apiTokenValidators.name!(" ", form({}))).toBe("required");
    expect(apiTokenValidators.scopes!([], form({}))).toBe("required");
  });

  it("accepts phones in any mask and chat ids", () => {
    expect(recipientsError("")).toBeNull();
    expect(
      recipientsError("+55 (11) 99999-0000\n\n99@lid, 120363@g.us"),
    ).toBeNull();
  });

  it.each(["Ana", "123", "5511999990000\nAna", "99@broadcast"])(
    "refuses %j",
    (recipients) => {
      expect(recipientsError(recipients)).toBe("invalid");
    },
  );

  it("builds the request", () => {
    expect(
      buildApiTokenInput(
        form({
          name: " Agente ",
          scopes: ["send"],
          deviceIds: ["d1"],
          recipients: " 5511999990000 \n99@lid",
          allowMediaUrls: true,
        }),
      ),
    ).toEqual({
      name: "Agente",
      scopes: ["send"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511999990000", "99@lid"],
      allowMediaUrls: true,
    });
  });

  it("ignores what was left from before the send scope was removed", () => {
    const input = form({
      scopes: ["read"],
      recipients: "Ana",
      allowMediaUrls: true,
    });
    expect(apiTokenValidators.recipients!("Ana", input)).toBeNull();
    expect(buildApiTokenInput(input)).toMatchObject({
      allowedRecipients: [],
      allowMediaUrls: false,
    });
  });
});
