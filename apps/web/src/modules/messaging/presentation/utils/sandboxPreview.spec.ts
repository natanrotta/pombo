import { describe, expect, it } from "vitest";
import { resolveBubbleKind } from "@/shared/components/chat/bubbleKind";
import { makeTemplate } from "@/test/factories";
import type { ChannelMessageRequest } from "@/modules/messaging/domain/entities/Message";
import { previewOf, templatePreviewOf } from "./sandboxPreview";

const file = { mimeType: "video/mp4", fileName: "a.mp4", sizeBytes: 10 };
const kindOf = (
  preview: ReturnType<typeof previewOf>,
  channel: "WHATSAPP" | "INSTAGRAM" | "WHATSAPP_OFFICIAL",
) => resolveBubbleKind({ ...preview, deletedAt: null }, channel);

describe("previewOf", () => {
  it("draws a GIF as the channel sends it", () => {
    const gif = { type: "gif" as const, media: { id: "u1" } };
    const whatsapp = previewOf(gif, "WHATSAPP", file);
    expect(whatsapp.type).toBe("video");
    expect(kindOf(whatsapp, "WHATSAPP")).toBe("gif");
    const instagram = previewOf(gif, "INSTAGRAM", {
      ...file,
      mimeType: "image/gif",
    });
    expect(instagram.type).toBe("image");
    expect(kindOf(instagram, "INSTAGRAM")).toBe("gif");
  });

  it.each<
    [
      ChannelMessageRequest,
      "WHATSAPP" | "INSTAGRAM" | "WHATSAPP_OFFICIAL",
      string,
    ]
  >([
    [{ type: "heart" }, "INSTAGRAM", "heart"],
    [
      {
        type: "location",
        location: { latitude: 1, longitude: 2 },
      },
      "WHATSAPP",
      "location",
    ],
    [
      { type: "contacts", contacts: [{ name: "Ana", phones: [] }] },
      "WHATSAPP",
      "contacts",
    ],
    [
      {
        type: "buttons",
        text: "Escolha",
        buttons: [{ id: "a", title: "A" }],
      },
      "INSTAGRAM",
      "buttons",
    ],
    [
      {
        type: "list",
        text: "Menu",
        buttonText: "Ver",
        sections: [{ title: "S", rows: [{ id: "a", title: "A" }] }],
      },
      "WHATSAPP_OFFICIAL",
      "list",
    ],
    [
      {
        type: "cta_url",
        text: "Veja",
        buttonText: "Abrir",
        url: "https://pingo.test",
      },
      "WHATSAPP_OFFICIAL",
      "cta_url",
    ],
  ])("draws %j as a %s bubble", (message, channel, kind) => {
    expect(kindOf(previewOf(message, channel, null), channel)).toBe(kind);
  });

  it("keeps the name typed for a document", () => {
    const preview = previewOf(
      {
        type: "document",
        media: { id: "u1" },
        fileName: "proposta.pdf",
        caption: "Segue",
      },
      "WHATSAPP",
      { mimeType: "application/pdf", fileName: "x.pdf", sizeBytes: 1 },
    );
    expect(preview.content).toEqual({
      media: {
        mimeType: "application/pdf",
        sizeBytes: 1,
        fileName: "proposta.pdf",
      },
      text: "Segue",
    });
  });
});

it("fills a template in", () => {
  const template = makeTemplate({
    body: "Oi {{1}}, seu pedido saiu.",
    header: null,
    footer: "Pingo",
    buttons: [],
  });
  const preview = templatePreviewOf({
    template,
    variables: { "body.1": "Ana" },
    headerMedia: null,
  });
  expect(preview).toEqual({
    type: "template",
    content: {
      text: "Oi Ana, seu pedido saiu.",
      template: { name: template.name, footer: "Pingo" },
    },
  });
});
