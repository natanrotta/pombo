import { describe, expect, it } from "vitest";
import { isTestable, toWebhookUrl, validateWebhookUrl } from "./webhookUrl";

describe("validateWebhookUrl", () => {
  it.each([
    "",
    "   ",
    "https://hooks.example.com/in",
    " https://a.io/x?y=1 ",
    "https://a.io:443/x",
    "https://a.io:1024/x",
    "https://a.io:8443/x",
  ])("accepts %j", (value) => expect(validateWebhookUrl(value)).toBeNull());

  it.each([
    "http://hooks.example.com/in",
    "ftp://hooks.example.com",
    "hooks.example.com",
    "https://",
    "not a url",
    "https://a.io:22/x",
    "https://a.io:80/x",
    "https://a.io:1023/x",
  ])("refuses %j: only https, on 443 or 1024 and up", (value) =>
    expect(validateWebhookUrl(value)).toBe("invalid_url"),
  );
});

describe("toWebhookUrl", () => {
  it("trims, and turns an empty field into null", () => {
    expect(toWebhookUrl(" https://a.io ")).toBe("https://a.io");
    expect(toWebhookUrl("  ")).toBeNull();
  });
});

describe("isTestable", () => {
  const SAVED = "https://hooks.example.com/in";

  it("only when the field holds the saved https URL", () => {
    expect(isTestable(SAVED, SAVED)).toBe(true);
    expect(isTestable(` ${SAVED} `, SAVED)).toBe(true);
  });

  it.each([
    ["empty, nothing saved", "", null],
    ["typed, not saved yet", SAVED, null],
    ["changed since it was saved", `${SAVED}/v2`, SAVED],
    ["cleared, not saved yet", "", SAVED],
    ["an old http URL", "http://a.io", "http://a.io"],
  ])("not when %s", (_, draft, saved) => {
    expect(isTestable(draft, saved)).toBe(false);
  });
});
