import type { InstagramInteractionsByIdsRequestDTO } from "@pingo/shared-types";
import type { z } from "zod";
import {
  HideInstagramInteractionDTOSchema,
  InstagramInteractionsByIdsDTOSchema,
  InstagramPostParamSchema,
  ListInstagramInteractionsDTOSchema,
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

  it("an image is an upload of Pingo's or an https URL", () => {
    const send = (media: object) =>
      SendInstagramMessageDTOSchema.safeParse({
        chatId: CHAT,
        message: { type: "image", media },
      }).success;
    expect(send({ mediaId: `${CHAT}.jpg` })).toBe(true);
    expect(send({ url: "https://example.com/a.png" })).toBe(true);
    for (const wrong of [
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
    expect(HideInstagramInteractionDTOSchema.safeParse({}).success).toBe(false);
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
