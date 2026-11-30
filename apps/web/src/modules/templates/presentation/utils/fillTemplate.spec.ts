import { describe, expect, it } from "vitest";
import { makeTemplate } from "@/test/factories";
import { fillText, isFilled, toTemplateContent } from "./fillTemplate";

const media = {
  mediaId: "media-1",
  type: "image" as const,
  mimeType: "image/png",
  fileName: "a.png",
  sizeBytes: 1,
};

describe("fillText", () => {
  it("fills the variables of one part and leaves the rest as it is", () => {
    const values = { "body.1": "Ana", "body.order": " 42 ", "header.1": "x" };
    expect(fillText("{{1}}, {{ order }} e {{2}}", "body", values)).toBe(
      "Ana, 42 e {{2}}",
    );
    expect(fillText("{{1}}", "body", { "body.1": "  " })).toBe("{{1}}");
  });

  it("does not read a value as a template", () => {
    expect(
      fillText("{{1}} {{2}}", "body", { "body.1": "{{2}}", "body.2": "$&" }),
    ).toBe("{{2}} $&");
  });
});

describe("isFilled", () => {
  it("needs every variable and the file of the header", () => {
    const template = makeTemplate({ headerMedia: "image" });
    const variables = { "body.1": "Ana" };
    expect(isFilled({ template, variables, headerMedia: media })).toBe(true);
    expect(isFilled({ template, variables, headerMedia: null })).toBe(false);
    expect(
      isFilled({ template, variables: { "body.1": " " }, headerMedia: media }),
    ).toBe(false);
  });

  it("has the limit of the API, without the spaces around", () => {
    const fill = (value: string) =>
      isFilled({
        template: makeTemplate(),
        variables: { "body.1": value },
        headerMedia: null,
      });
    expect(fill(` ${"a".repeat(1024)} `)).toBe(true);
    expect(fill("a".repeat(1025))).toBe(false);
  });
});

it("sends only the variables of the template", () => {
  expect(
    toTemplateContent({
      template: makeTemplate(),
      variables: { "body.1": " Ana ", "body.9": "old" },
      headerMedia: media,
    }),
  ).toEqual({
    type: "template",
    templateId: "t1",
    variables: { "body.1": "Ana" },
    headerMedia: { mediaId: "media-1" },
  });
});
