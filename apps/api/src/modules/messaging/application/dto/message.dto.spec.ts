import type { z } from "zod";
import type {
  SendChatMessageRequestDTO,
  SendDeviceMessageRequestDTO,
} from "@pingo/shared-types";
import {
  MAX_TEXT_LENGTH,
  SendChatMessageDTOSchema,
  SendDeviceMessageDTOSchema,
} from "./message.dto";

const UPLOAD = "3f2b8c1e-8f5e-4b8a-9b51-6f3c2d1e0a9b";

describe("SendChatMessageDTOSchema", () => {
  it("accepts a chat and an optional message to quote", () => {
    expect(
      SendChatMessageDTOSchema.parse({ chatJid: "99@lid", text: " oi " }),
    ).toEqual({ chatJid: "99@lid", text: "oi" });
  });

  it.each([
    { chatJid: "5511", text: "oi" },
    { chatJid: "99@lid", text: "x".repeat(MAX_TEXT_LENGTH + 1) },
    { chatJid: "99@lid", text: "oi", quotedMessageId: "not-a-uuid" },
  ])("refuses a bad chat, a huge text or a bad quote", (body) => {
    expect(SendChatMessageDTOSchema.safeParse(body).success).toBe(false);
  });
});

describe("SendDeviceMessageDTOSchema", () => {
  it.each([
    { to: { phone: "5548999999999" }, message: { type: "text", text: "oi" } },
    {
      to: { chatJid: "120363000000000001@g.us" },
      message: { type: "sticker", media: { id: UPLOAD } },
    },
    {
      to: { chatId: UPLOAD },
      message: { type: "gif", media: { id: UPLOAD }, caption: "olha" },
    },
    {
      to: { phone: "+5548999999999" },
      message: {
        type: "location",
        location: { latitude: -27.6, longitude: -48.5, name: "Pingo" },
      },
    },
    { to: { chatId: UPLOAD }, message: { type: "heart" } },
    {
      to: { chatId: UPLOAD },
      message: { type: "text", text: "oi" },
      replyToMessageId: UPLOAD,
    },
  ])("accepts a send of any channel: $message.type", (body) => {
    expect(SendDeviceMessageDTOSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    // A phone without its country is another number.
    { to: { phone: "(48) 99999-9999" }, message: { type: "text", text: "a" } },
    // One recipient only.
    {
      to: { phone: "5548999999999", chatId: UPLOAD },
      message: { type: "text", text: "a" },
    },
    { to: { phone: "5548999999999" }, message: { type: "text", text: " " } },
    { to: { phone: "5548999999999" }, message: { type: "image", media: {} } },
    { to: { phone: "5548999999999" }, message: { type: "reaction" } },
    // A quote is a message of Pingo, by its id.
    {
      to: { chatId: UPLOAD },
      message: { type: "text", text: "a" },
      replyToMessageId: "not-a-uuid",
    },
    // Nothing else rides along.
    {
      to: { phone: "5548999999999" },
      message: { type: "text", text: "a" },
      lastMessageId: UPLOAD,
    },
  ])("refuses a bad recipient, content or field (%#)", (body) => {
    expect(SendDeviceMessageDTOSchema.safeParse(body).success).toBe(false);
  });

  it("accepts every body the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`.
    expectTypeOf<SendDeviceMessageRequestDTO>().toMatchTypeOf<
      z.input<typeof SendDeviceMessageDTOSchema>
    >();
  });
});

describe("message request DTOs ↔ @pingo/shared-types", () => {
  it("accept exactly the bodies the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof SendChatMessageDTOSchema>
    >().toEqualTypeOf<SendChatMessageRequestDTO>();
  });
});
