import { describe, expect, it } from "vitest";
import i18n from "@/shared/i18n";
import {
  GUIDE_CLIENTS,
  guideSteps,
  isLocalUrl,
  TOKEN_PLACEHOLDER,
} from "./connectionGuides";

const API = "https://pingo.test/api";
const valuesOf = (...args: Parameters<typeof guideSteps>) =>
  guideSteps(...args).flatMap(({ fields }) => fields);

describe("guideSteps", () => {
  it.each(GUIDE_CLIENTS)(
    "$id points at this server, with the token",
    ({ id }) => {
      const address = id === "rest" ? `${API}/v1/` : `${API}/mcp`;
      for (const [token, expected] of [
        [undefined, TOKEN_PLACEHOLDER],
        ["pgo_new", "pgo_new"],
      ] as const) {
        const all = valuesOf(id, API, token)
          .map(({ value }) => value)
          .join(" ");
        expect(all).toContain(address);
        expect(all).toContain(expected);
      }
    },
  );

  it("never puts the URL and the token in the same field of a form", () => {
    for (const { id } of GUIDE_CLIENTS) {
      for (const field of valuesOf(id, API, "pgo_new")) {
        if (field.id === "command") continue;
        expect(
          field.value.includes("pgo_new") && field.value.includes(API),
        ).toBe(false);
      }
    }
    expect(valuesOf("openbot", API).find(({ id }) => id === "url")?.value).toBe(
      `${API}/mcp`,
    );
  });

  it("asks Executor for an app that gets the token outside the prompt", () => {
    const fields = valuesOf("executor", API, "pgo_new");
    const prompt = fields.find(({ id }) => id === "prompt")?.value;
    for (const text of [
      `${API}/mcp`,
      "mcpRouter",
      "bearer(token)",
      "Require approval for every tool that is not marked read-only",
    ]) {
      expect(prompt).toContain(text);
    }
    expect(prompt).not.toContain("pgo_");
    // Executor adds "Bearer" itself.
    expect(fields.find(({ id }) => id === "token")?.value).toBe("pgo_new");
  });

  it("has every text in every language", () => {
    for (const language of ["pt-BR", "en", "es"]) {
      const t = i18n.getFixedT(language, "settings") as (key: string) => string;
      for (const { id } of GUIDE_CLIENTS) {
        const keys = [
          `guide.apps.${id}`,
          ...guideSteps(id, API).flatMap((step) => [
            `guide.steps.${id}.${step.id}`,
            ...step.fields.map((field) => `guide.fields.${field.id}`),
          ]),
        ];
        for (const key of keys) expect(t(key)).not.toBe(key);
      }
    }
  });
});

describe("isLocalUrl", () => {
  it.each([
    ["http://localhost:4000/api", true],
    ["http://127.0.0.1:4444/api", true],
    ["http://[::1]:4000/api", true],
    ["https://pingo.example.com/api", false],
    ["https://localhost.example.com/api", false],
  ])("%s → %s", (url, expected) => {
    expect(isLocalUrl(url)).toBe(expected);
  });
});
