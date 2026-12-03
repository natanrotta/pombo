import { describe, expect, it } from "vitest";
import type { DeviceType } from "@pingo/shared-types";
import type { UploadedMedia } from "@/modules/messaging/domain/entities/Message";
import {
  buildMessage,
  buildRecipient,
  clampCount,
  fileError,
  initialSandboxForm,
  recipientModesOf,
  sandboxTypesOf,
  sandboxValidators,
  withType,
  type SandboxForm,
} from "./sandboxForm";

const formOf = (
  channel: DeviceType,
  fields: Partial<SandboxForm> = {},
): SandboxForm => ({
  ...initialSandboxForm(channel),
  phone: "(48) 99999-9999",
  ...fields,
});

/** Every error of a form, by field. */
const errorsOf = (form: SandboxForm) =>
  Object.fromEntries(
    Object.entries(sandboxValidators).flatMap(([field, validate]) => {
      const error = validate?.(form[field as keyof SandboxForm] as never, form);
      return error ? [[field, error]] : [];
    }),
  );

const upload: UploadedMedia = {
  id: "3f2b8c1e-8f5e-4b8a-9b51-6f3c2d1e0a9b",
  kind: "image",
  mimeType: "image/png",
  sizeBytes: 10,
  fileName: "foto.png",
  usableUntil: "2026-12-03T00:00:00.000Z",
};

describe("the types of each channel", () => {
  it("are what the channel sends, but a reaction", () => {
    expect(sandboxTypesOf("WHATSAPP")).toEqual([
      "text",
      "image",
      "audio",
      "video",
      "document",
      "sticker",
      "gif",
      "location",
      "contacts",
    ]);
    expect(sandboxTypesOf("WHATSAPP_OFFICIAL")).toEqual(
      expect.arrayContaining(["buttons", "list", "cta_url", "template"]),
    );
    expect(sandboxTypesOf("WHATSAPP_OFFICIAL")).not.toContain("reaction");
    expect(sandboxTypesOf("INSTAGRAM")).toEqual([
      "text",
      "image",
      "audio",
      "video",
      "document",
      "gif",
      "buttons",
      "cta_url",
      "heart",
    ]);
  });

  it("send to a phone, a group of a QR number, or an Instagram chat", () => {
    expect(recipientModesOf("WHATSAPP")).toEqual(["phone", "group"]);
    expect(recipientModesOf("WHATSAPP_OFFICIAL")).toEqual(["phone"]);
    expect(recipientModesOf("INSTAGRAM")).toEqual(["chat"]);
  });
});

describe("the validation of each type", () => {
  it("wants a phone with its country", () => {
    expect(errorsOf(formOf("WHATSAPP", { text: "oi", phone: "123" }))).toEqual({
      phone: "phoneInvalid",
    });
    expect(errorsOf(formOf("WHATSAPP", { text: "oi" }))).toEqual({});
  });

  it("wants a group, or a chat, in their modes", () => {
    expect(
      errorsOf(formOf("WHATSAPP", { text: "oi", recipientMode: "group" })),
    ).toEqual({ groupJid: "groupRequired" });
    expect(errorsOf(formOf("INSTAGRAM", { text: "oi" }))).toEqual({
      chatId: "chatRequired",
    });
  });

  it("keeps a text, with the suffix of the burst, within the channel", () => {
    expect(errorsOf(formOf("WHATSAPP", { text: " " }))).toEqual({
      text: "textRequired",
    });
    const text = "a".repeat(4090);
    expect(errorsOf(formOf("WHATSAPP", { text }))).toEqual({});
    expect(errorsOf(formOf("WHATSAPP", { text, count: 10 }))).toEqual({
      text: "tooLong:4088",
    });
    // Instagram counts bytes: 300 emoji are 1200.
    expect(
      errorsOf(formOf("INSTAGRAM", { chatId: "c1", text: "🐧".repeat(300) })),
    ).toEqual({ text: "tooLong:1000" });
  });

  it("checks a location", () => {
    const form = withType(formOf("WHATSAPP"), "location");
    expect(errorsOf({ ...form, latitude: "91", longitude: "x" })).toEqual({
      latitude: "latitudeInvalid",
      longitude: "longitudeInvalid",
    });
    expect(
      errorsOf({ ...form, latitude: "-27,59", longitude: "-48.54" }),
    ).toEqual({});
  });

  it("checks a contact", () => {
    const form = withType(formOf("WHATSAPP"), "contacts");
    expect(errorsOf({ ...form, contactPhone: "12" })).toEqual({
      contactName: "contactNameRequired",
      contactPhone: "phoneInvalid",
    });
  });

  it("checks buttons against the channel's limits", () => {
    const official = withType(formOf("WHATSAPP_OFFICIAL"), "buttons");
    expect(errorsOf({ ...official, text: "Escolha" })).toEqual({
      options: "optionsRequired",
    });
    expect(
      errorsOf({ ...official, text: "Escolha", options: "a\nb\nc\nd" }),
    ).toEqual({ options: "optionsTooMany:3" });
    expect(
      errorsOf({ ...official, text: "Escolha", options: "Sim\nSim" }),
    ).toEqual({ options: "optionsRepeated" });
    // Thirteen quick replies on Instagram.
    const instagram = withType(
      formOf("INSTAGRAM", { chatId: "c1" }),
      "buttons",
    );
    const options = Array.from({ length: 13 }, (_, i) => `op ${i}`).join("\n");
    expect(errorsOf({ ...instagram, text: "Escolha", options })).toEqual({});
  });

  it("checks a list and a link button", () => {
    const list = withType(formOf("WHATSAPP_OFFICIAL"), "list");
    expect(errorsOf({ ...list, text: "Menu", options: "a" })).toEqual({
      buttonText: "buttonTextRequired",
      sectionTitle: "sectionRequired",
    });
    const link = withType(formOf("WHATSAPP_OFFICIAL"), "cta_url");
    expect(
      errorsOf({
        ...link,
        text: "Veja",
        buttonText: "Abrir",
        url: "http://pingo.test",
      }),
    ).toEqual({ url: "urlInvalid" });
  });

  it("wants a template, and a file for the types with one", () => {
    expect(errorsOf(withType(formOf("WHATSAPP_OFFICIAL"), "template"))).toEqual(
      { template: "templateRequired" },
    );
    const image = withType(formOf("WHATSAPP"), "image");
    expect(fileError(image, null)).toBe("fileRequired");
    expect(fileError(image, upload)).toBeNull();
    expect(fileError(withType(image, "location"), null)).toBeNull();
  });

  it("keeps the count between 1 and 10", () => {
    expect(clampCount(0)).toBe(1);
    expect(clampCount(25)).toBe(10);
    expect(errorsOf(formOf("WHATSAPP", { text: "oi", count: 11 }))).toEqual({
      count: "countInvalid:10",
    });
  });
});

describe("the send", () => {
  it("goes to a phone with its country, a group or a chat", () => {
    expect(buildRecipient(formOf("WHATSAPP"))).toEqual({
      phone: "5548999999999",
    });
    expect(
      buildRecipient(
        formOf("WHATSAPP", { recipientMode: "group", groupJid: "1@g.us" }),
      ),
    ).toEqual({ chatJid: "1@g.us" });
    expect(buildRecipient(formOf("INSTAGRAM", { chatId: "c1" }))).toEqual({
      chatId: "c1",
    });
  });

  it("numbers the texts of a burst", () => {
    const form = formOf("WHATSAPP", { text: " Oi " });
    expect(buildMessage(form, null, 1, 1)).toEqual({
      type: "text",
      text: "Oi",
    });
    expect(buildMessage(form, null, 2, 3)).toEqual({
      type: "text",
      text: "Oi (2/3)",
    });
  });

  it("names the uploaded file, without a caption on Instagram", () => {
    const official = withType(formOf("WHATSAPP_OFFICIAL"), "gif");
    expect(
      buildMessage({ ...official, caption: "olha" }, upload, 1, 1),
    ).toEqual({ type: "gif", media: { id: upload.id }, caption: "olha" });
    const instagram = withType(formOf("INSTAGRAM"), "image");
    expect(
      buildMessage({ ...instagram, caption: "olha" }, upload, 1, 1),
    ).toEqual({ type: "image", media: { id: upload.id } });
    expect(buildMessage(instagram, null, 1, 1)).toBeNull();
  });

  it("builds interactive messages, without a frame on Instagram", () => {
    const form = {
      ...withType(formOf("INSTAGRAM"), "buttons"),
      text: "Escolha",
      header: "Topo",
      options: "Sim\n\n Não ",
    };
    expect(buildMessage(form, null, 1, 1)).toEqual({
      type: "buttons",
      text: "Escolha",
      buttons: [
        { id: "opcao_1", title: "Sim" },
        { id: "opcao_2", title: "Não" },
      ],
    });
    const list = {
      ...withType(formOf("WHATSAPP_OFFICIAL"), "list"),
      text: "Menu",
      footer: "Pingo",
      buttonText: "Ver",
      sectionTitle: "Planos",
      options: "Básico",
    };
    expect(buildMessage(list, null, 1, 1)).toEqual({
      type: "list",
      text: "Menu",
      header: undefined,
      footer: "Pingo",
      buttonText: "Ver",
      sections: [
        { title: "Planos", rows: [{ id: "opcao_1", title: "Básico" }] },
      ],
    });
  });

  it("builds a location and a contact", () => {
    expect(
      buildMessage(
        {
          ...withType(formOf("WHATSAPP"), "location"),
          latitude: "-27,59",
          longitude: "-48.54",
          placeName: "Pingo",
        },
        null,
        1,
        1,
      ),
    ).toEqual({
      type: "location",
      location: {
        latitude: -27.59,
        longitude: -48.54,
        name: "Pingo",
        address: undefined,
      },
    });
    expect(
      buildMessage(
        {
          ...withType(formOf("WHATSAPP"), "contacts"),
          contactName: "Ana",
          contactPhone: "+55 (48) 99999-0000",
        },
        null,
        1,
        1,
      ),
    ).toEqual({
      type: "contacts",
      contacts: [{ name: "Ana", phones: ["5548999990000"] }],
    });
  });

  it("leaves a template to its own route, and clears the content on a new type", () => {
    expect(
      buildMessage(
        withType(formOf("WHATSAPP_OFFICIAL"), "template"),
        null,
        1,
        1,
      ),
    ).toBeNull();
    const changed = withType(
      formOf("WHATSAPP", { text: "oi", count: 3 }),
      "image",
    );
    expect(changed).toMatchObject({ type: "image", text: "", count: 3 });
    expect(changed.phone).toBe("(48) 99999-9999");
  });
});
