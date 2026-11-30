import type { z } from "zod";
import type {
  SendAudioMessageRequestDTO,
  SendChatMessageRequestDTO,
  SendDocumentMessageRequestDTO,
  SendGroupMessageRequestDTO,
  SendImageMessageRequestDTO,
  SendTextMessageRequestDTO,
  SendVideoMessageRequestDTO,
} from "@pingo/shared-types";
import {
  MAX_TEXT_LENGTH,
  SendChatMessageDTOSchema,
  SendMessageDTOSchema,
  toMediaMessage,
  SendGroupMessageDTOSchema,
  SendImageDTOSchema,
  SendAudioDTOSchema,
  SendVideoDTOSchema,
  SendDocumentDTOSchema,
} from "./message.dto";

describe("message DTOs", () => {
  describe("SendMessageDTOSchema", () => {
    it("accepts a phone and text, trimming both", () => {
      const parsed = SendMessageDTOSchema.parse({
        phone: "  5548999999999  ",
        text: "  oi  ",
      });
      expect(parsed.phone).toBe("5548999999999");
      expect(parsed.text).toBe("oi");
    });

    it("rejects an empty text", () => {
      expect(() =>
        SendMessageDTOSchema.parse({ phone: "5548999999999", text: "" }),
      ).toThrow();
    });

    it("rejects a too-short phone", () => {
      expect(() =>
        SendMessageDTOSchema.parse({ phone: "12", text: "oi" }),
      ).toThrow();
    });
  });

  describe("SendGroupMessageDTOSchema", () => {
    it("accepts a group JID and text, trimming both", () => {
      const parsed = SendGroupMessageDTOSchema.parse({
        groupJid: "  120363000000000001@g.us  ",
        text: "  oi  ",
      });
      expect(parsed.groupJid).toBe("120363000000000001@g.us");
      expect(parsed.text).toBe("oi");
    });

    it("accepts a legacy group JID with a hyphen", () => {
      expect(
        SendGroupMessageDTOSchema.parse({
          groupJid: "5511999999999-1600000000@g.us",
          text: "oi",
        }).groupJid,
      ).toBe("5511999999999-1600000000@g.us");
    });

    it("accepts any non-empty local part ending in @g.us (list↔send coherence)", () => {
      // Whatever GET /devices/:id/groups surfaces must be sendable — do not
      // over-constrain the id shape to digits only.
      expect(
        SendGroupMessageDTOSchema.parse({
          groupJid: "120363abc-DEF_123@g.us",
          text: "oi",
        }).groupJid,
      ).toBe("120363abc-DEF_123@g.us");
    });

    it("rejects a JID without the @g.us suffix", () => {
      expect(() =>
        SendGroupMessageDTOSchema.parse({
          groupJid: "5548999999999@s.whatsapp.net",
          text: "oi",
        }),
      ).toThrow();
    });

    it("rejects a bare phone number as groupJid", () => {
      expect(() =>
        SendGroupMessageDTOSchema.parse({
          groupJid: "5548999999999",
          text: "oi",
        }),
      ).toThrow();
    });

    it("rejects an empty text", () => {
      expect(() =>
        SendGroupMessageDTOSchema.parse({
          groupJid: "120363000000000001@g.us",
          text: "",
        }),
      ).toThrow();
    });
  });

  describe("rich send DTOs", () => {
    it("SendImageDTOSchema accepts phone + image and an optional caption", () => {
      const parsed = SendImageDTOSchema.parse({
        phone: "5548999999999",
        image: "https://ex.com/a.png",
        caption: "hi",
      });
      expect(parsed.image).toBe("https://ex.com/a.png");
      expect(parsed.caption).toBe("hi");
    });

    it("SendImageDTOSchema rejects a missing image", () => {
      expect(() =>
        SendImageDTOSchema.parse({ phone: "5548999999999" }),
      ).toThrow();
    });

    it("SendAudioDTOSchema accepts phone + audio and rejects a missing audio", () => {
      expect(
        SendAudioDTOSchema.parse({
          phone: "5548999999999",
          audio: "https://ex.com/a.ogg",
        }).audio,
      ).toBe("https://ex.com/a.ogg");
      expect(() =>
        SendAudioDTOSchema.parse({ phone: "5548999999999" }),
      ).toThrow();
    });

    it("SendVideoDTOSchema accepts phone + video and rejects a missing video", () => {
      expect(
        SendVideoDTOSchema.parse({
          phone: "5548999999999",
          video: "https://ex.com/a.mp4",
        }).video,
      ).toBe("https://ex.com/a.mp4");
      expect(() =>
        SendVideoDTOSchema.parse({ phone: "5548999999999" }),
      ).toThrow();
    });

    it("SendDocumentDTOSchema accepts optional fileName + caption", () => {
      const parsed = SendDocumentDTOSchema.parse({
        phone: "5548999999999",
        document: "https://ex.com/a.pdf",
      });
      expect(parsed.fileName).toBeUndefined();
    });
  });
});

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

describe("toMediaMessage", () => {
  it("reads the file from the field named after the type", () => {
    expect(
      toMediaMessage("document", {
        document: "https://e.com/a.pdf",
        image: "https://e.com/other.png",
        caption: "veja",
        fileName: "a.pdf",
      }),
    ).toEqual({
      type: "document",
      media: "https://e.com/a.pdf",
      caption: "veja",
      fileName: "a.pdf",
    });
  });
});

describe("message request DTOs ↔ @pingo/shared-types", () => {
  it("accept exactly the bodies the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`.
    expectTypeOf<
      z.input<typeof SendMessageDTOSchema>
    >().toEqualTypeOf<SendTextMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendChatMessageDTOSchema>
    >().toEqualTypeOf<SendChatMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendGroupMessageDTOSchema>
    >().toEqualTypeOf<SendGroupMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendImageDTOSchema>
    >().toEqualTypeOf<SendImageMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendAudioDTOSchema>
    >().toEqualTypeOf<SendAudioMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendVideoDTOSchema>
    >().toEqualTypeOf<SendVideoMessageRequestDTO>();
    expectTypeOf<
      z.input<typeof SendDocumentDTOSchema>
    >().toEqualTypeOf<SendDocumentMessageRequestDTO>();
  });
});
