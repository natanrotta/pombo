import type {
  InstagramInteractionsByIdsRequestDTO,
  InstagramLoginSignupRequestDTO,
  InstagramSignupRequestDTO,
  ListSignupInstagramAccountsRequestDTO,
} from "@pingo/shared-types";
import type { z } from "zod";
import {
  InstagramInteractionsByIdsDTOSchema,
  InstagramLoginSignupDTOSchema,
  InstagramPostParamSchema,
  InstagramSignupDTOSchema,
  ListInstagramInteractionsDTOSchema,
  ListSignupInstagramAccountsDTOSchema,
  RegisterInstagramDeviceDTOSchema,
  ReplyInstagramInteractionDTOSchema,
  SendInstagramMessageDTOSchema,
} from "./instagram.dto";

const CHAT = "3f1c2f0e-0000-4000-8000-000000000001";

describe("Instagram DTOs", () => {
  it("registers with a name, the account's id and a token", () => {
    const valid = {
      name: "Cuidda",
      instagramId: "17841473733036743",
      token: "EAAB".padEnd(40, "x"),
    };
    expect(RegisterInstagramDeviceDTOSchema.parse(valid)).toEqual(valid);
    for (const wrong of [
      { ...valid, instagramId: "@cuidda.demo" },
      { ...valid, token: "short" },
      { ...valid, token: "has a space".padEnd(40, "x") },
      { ...valid, extra: true },
    ]) {
      expect(RegisterInstagramDeviceDTOSchema.safeParse(wrong).success).toBe(
        false,
      );
    }
  });

  it("counts a text in bytes, as Meta does", () => {
    const send = (text: string) =>
      SendInstagramMessageDTOSchema.safeParse({
        chatId: CHAT,
        message: { type: "text", text },
      }).success;
    expect(send("a".repeat(1000))).toBe(true);
    expect(send("a".repeat(1001))).toBe(false);
    // 334 characters, 1001 bytes.
    expect(send("é".repeat(1) + "€".repeat(333))).toBe(false);
    expect(send("\uD83D")).toBe(false);
  });

  it("an image is an https URL (an upload of `POST /media` is one)", () => {
    const send = (media: object) =>
      SendInstagramMessageDTOSchema.safeParse({
        chatId: CHAT,
        message: { type: "image", media },
      }).success;
    expect(send({ url: "https://example.com/a.png" })).toBe(true);
    for (const wrong of [
      { mediaId: `${CHAT}.jpg` },
      { mediaId: "../etc/passwd" },
      { url: "http://example.com/a.png" },
      { url: "file:///etc/passwd" },
      { mediaId: `${CHAT}.jpg`, url: "https://example.com/a.png" },
    ]) {
      expect(send(wrong)).toBe(false);
    }
  });

  it("sends every kind Instagram takes, within Meta's limits", () => {
    const send = (message: object) =>
      SendInstagramMessageDTOSchema.safeParse({ chatId: CHAT, message })
        .success;
    const url = "https://example.com/a";
    const buttons = (count: number, title = "Opção") =>
      Array.from({ length: count }, (_, index) => ({
        id: `b${index}`,
        title: `${title}${index}`.slice(0, 20),
      }));
    for (const valid of [
      { type: "gif", media: { url } },
      { type: "video", media: { url } },
      { type: "audio", media: { url } },
      { type: "document", media: { url }, fileName: "a.pdf" },
      { type: "heart" },
      { type: "buttons", text: "Escolha", buttons: buttons(13) },
      { type: "cta_url", text: "x".repeat(640), buttonText: "Ver", url },
      { type: "reaction", messageId: CHAT, emoji: "❤️" },
      { type: "reaction", messageId: CHAT, emoji: "" },
    ]) {
      expect(send(valid)).toBe(true);
    }
    for (const wrong of [
      { type: "video", media: { url: "http://example.com/a" } },
      { type: "video", media: { mediaId: `${CHAT}.jpg` } },
      { type: "document", media: { url }, fileName: "x".repeat(241) },
      { type: "heart", text: "oi" },
      { type: "buttons", text: "Escolha", buttons: buttons(14) },
      {
        type: "buttons",
        text: "Escolha",
        buttons: [{ id: "a", title: "x".repeat(21) }],
      },
      { type: "buttons", text: "x".repeat(1001), buttons: buttons(1) },
      { type: "cta_url", text: "x".repeat(641), buttonText: "Ver", url },
      { type: "cta_url", text: "x", buttonText: "x".repeat(21), url },
      {
        type: "cta_url",
        text: "x",
        buttonText: "Ver",
        url: "http://example.com",
      },
      { type: "reaction", messageId: "m1", emoji: "❤️" },
      { type: "list", text: "x" },
      { type: "sticker", media: { url } },
    ]) {
      expect(send(wrong)).toBe(false);
    }
  });

  it("a public answer is a comment, and a private one a message", () => {
    expect(
      ReplyInstagramInteractionDTOSchema.safeParse({
        kind: "PUBLIC",
        text: "x".repeat(2200),
      }).success,
    ).toBe(true);
    expect(
      ReplyInstagramInteractionDTOSchema.safeParse({
        kind: "PRIVATE",
        text: "x".repeat(1001),
      }).success,
    ).toBe(false);
    expect(
      ReplyInstagramInteractionDTOSchema.safeParse({ kind: "OTHER", text: "x" })
        .success,
    ).toBe(false);
  });

  it("lists with defaults, and refuses what it does not know", () => {
    expect(ListInstagramInteractionsDTOSchema.parse({})).toEqual({ limit: 50 });
    expect(
      ListInstagramInteractionsDTOSchema.safeParse({ kind: "STORY" }).success,
    ).toBe(false);
  });

  it("asks for 1 to 100 interactions by their ids", () => {
    expectTypeOf<
      z.input<typeof InstagramInteractionsByIdsDTOSchema>
    >().toEqualTypeOf<InstagramInteractionsByIdsRequestDTO>();
    expect(InstagramInteractionsByIdsDTOSchema.parse({ ids: [CHAT] })).toEqual({
      ids: [CHAT],
    });
    for (const wrong of [
      { ids: [] },
      { ids: ["nope"] },
      { ids: Array.from({ length: 101 }, () => CHAT) },
      { ids: [CHAT], extra: 1 },
    ]) {
      expect(InstagramInteractionsByIdsDTOSchema.safeParse(wrong).success).toBe(
        false,
      );
    }
  });

  it("a post is one of Meta's numeric ids, never a path", () => {
    expect(
      InstagramPostParamSchema.safeParse({ id: CHAT, mediaId: "1790000" })
        .success,
    ).toBe(true);
    for (const mediaId of ["../me", "abc", ""]) {
      expect(
        InstagramPostParamSchema.safeParse({ id: CHAT, mediaId }).success,
      ).toBe(false);
    }
  });
});

describe("Instagram signup DTOs", () => {
  const login = "EAAG".padEnd(200, "x");

  it("take the account and the token of the login", () => {
    const valid = {
      name: "IG",
      instagramId: "17841400000000001",
      accessToken: login,
    };
    expect(InstagramSignupDTOSchema.parse(valid)).toEqual(valid);
    expect(
      InstagramSignupDTOSchema.safeParse({ ...valid, instagramId: "abc" })
        .success,
    ).toBe(false);
    expect(
      InstagramSignupDTOSchema.safeParse({ ...valid, accessToken: "short" })
        .success,
    ).toBe(false);
    expect(
      ListSignupInstagramAccountsDTOSchema.safeParse({ accessToken: login })
        .success,
    ).toBe(true);
  });

  it("match the shared contract", () => {
    expectTypeOf<
      z.input<typeof InstagramSignupDTOSchema>
    >().toEqualTypeOf<InstagramSignupRequestDTO>();
    expectTypeOf<
      z.input<typeof ListSignupInstagramAccountsDTOSchema>
    >().toEqualTypeOf<ListSignupInstagramAccountsRequestDTO>();
  });
});

describe("InstagramLoginSignupDTOSchema", () => {
  const valid = {
    name: "",
    code: "AQBx_the-code.1",
    redirectUri: "https://app.pingo.test/oauth/instagram",
  };
  const accepts = (overrides: object) =>
    InstagramLoginSignupDTOSchema.safeParse({ ...valid, ...overrides }).success;

  it("takes the code and the callback of the web", () => {
    expect(accepts({})).toBe(true);
    expect(
      accepts({ redirectUri: "http://localhost:4000/oauth/instagram" }),
    ).toBe(true);
  });

  it.each([
    ["http outside this machine", "http://app.pingo.test/oauth/instagram"],
    ["another path", "https://app.pingo.test/oauth/other"],
    ["a query", "https://app.pingo.test/oauth/instagram?x=1"],
    ["credentials", "https://u:p@app.pingo.test/oauth/instagram"],
  ])("refuses a callback with %s", (_name, redirectUri) => {
    expect(accepts({ redirectUri })).toBe(false);
  });

  it("refuses a code with the #_ of the URL", () => {
    expect(accepts({ code: "AQBx-the-code#_" })).toBe(false);
  });

  it("matches the shared contract", () => {
    expectTypeOf<
      z.input<typeof InstagramLoginSignupDTOSchema>
    >().toEqualTypeOf<InstagramLoginSignupRequestDTO>();
  });
});
