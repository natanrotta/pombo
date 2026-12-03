import { describe, expect, it } from "vitest";
import {
  sandboxTemplatePath,
  sandboxTemplateVariables,
} from "./sandboxTemplate";

describe("sandboxTemplatePath", () => {
  it("opens the Sandbox tab of the device on the template", () => {
    expect(sandboxTemplatePath("o1", "t 1")).toBe(
      "/devices/o1?tab=sandbox&template=t%201",
    );
  });
});

describe("sandboxTemplateVariables", () => {
  it("reads the values the link carried", () => {
    expect(
      sandboxTemplateVariables({
        templateVariables: { "body.1": "Ana", "body.2": 3 },
      }),
    ).toEqual({ "body.1": "Ana" });
  });

  it.each([null, undefined, "x", {}, { templateVariables: null }])(
    "is empty for %j",
    (state) => {
      expect(sandboxTemplateVariables(state)).toEqual({});
    },
  );
});
