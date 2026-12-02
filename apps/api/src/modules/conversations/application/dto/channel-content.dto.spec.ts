import { z } from "zod";
import type {
  SendButtons,
  SendLinkButton,
  SendList,
  SharedContact,
  SharedLocation,
} from "@pingo/shared-types";
import {
  buttonsShape,
  linkButtonShape,
  listShape,
  sharedContactsField,
  sharedLocationField,
} from "./channel-content.dto";

const buttons = z.object(buttonsShape).strict();
const list = z.object(listShape).strict();
const linkButton = z.object(linkButtonShape).strict();

const row = (id: string) => ({ id, title: `Opção ${id}` });

describe("sharedLocationField", () => {
  it.each<[object, boolean]>([
    [{ latitude: -23.5, longitude: -46.6 }, true],
    [{ latitude: 90, longitude: 180, name: "Loja", address: "Rua 1" }, true],
    [{ latitude: 91, longitude: 0 }, false],
    [{ latitude: 0, longitude: -181 }, false],
    [{ latitude: 0 }, false],
    [{ latitude: 0, longitude: 0, name: " " }, false],
    [{ latitude: 0, longitude: 0, live: true }, false],
  ])("%j: %s", (location, isOk) => {
    expect(sharedLocationField.safeParse(location).success).toBe(isOk);
  });
});

describe("sharedContactsField", () => {
  it("keeps only the digits of a phone", () => {
    expect(
      sharedContactsField.parse([
        { name: "Ana", phones: ["+55 (11) 99999-0000"] },
        { name: "Caio" },
      ]),
    ).toEqual([
      { name: "Ana", phones: ["5511999990000"] },
      { name: "Caio", phones: [] },
    ]);
  });

  it.each<[unknown, boolean]>([
    [[], false],
    [Array.from({ length: 11 }, () => ({ name: "Ana" })), false],
    [[{ name: "" }], false],
    [[{ name: "Ana", phones: ["12"] }], false],
    [[{ name: "Ana", phones: ["ana@x"] }], false],
  ])("%j: %s", (contacts, isOk) => {
    expect(sharedContactsField.safeParse(contacts).success).toBe(isOk);
  });
});

describe("buttonsShape (Meta's reply buttons)", () => {
  const valid = { text: "Confirma?", buttons: [{ id: "y", title: "Sim" }] };
  const accepts = (body: object): boolean =>
    buttons.safeParse({ ...valid, ...body }).success;

  it("takes up to 3, with a header and a footer", () => {
    const body = {
      text: "x".repeat(1024),
      header: "h".repeat(60),
      footer: "f".repeat(60),
      buttons: [
        { id: "i".repeat(256), title: "t".repeat(20) },
        { id: "b", title: "B" },
        { id: "c", title: "C" },
      ],
    };
    expect(buttons.parse(body)).toEqual(body);
  });

  it.each<[string, object]>([
    ["none", { buttons: [] }],
    [
      "four",
      { buttons: ["a", "b", "c", "d"].map((id) => ({ id, title: id })) },
    ],
    ["a longer title", { buttons: [{ id: "a", title: "t".repeat(21) }] }],
    ["a longer id", { buttons: [{ id: "i".repeat(257), title: "A" }] }],
    ["a blank title", { buttons: [{ id: "a", title: " " }] }],
    [
      "two with the same title",
      {
        buttons: [
          { id: "a", title: "Sim" },
          { id: "b", title: "Sim" },
        ],
      },
    ],
    [
      "two with the same id",
      {
        buttons: [
          { id: "a", title: "Sim" },
          { id: "a", title: "Não" },
        ],
      },
    ],
    ["a longer body", { text: "x".repeat(1025) }],
    ["no body", { text: "" }],
    ["a longer header", { header: "h".repeat(61) }],
    ["a longer footer", { footer: "f".repeat(61) }],
    ["a URL in a button", { buttons: [{ id: "a", title: "A", url: "x" }] }],
  ])("refuses %s", (_name, body) => {
    expect(accepts(body)).toBe(false);
  });
});

describe("listShape (Meta's list)", () => {
  const valid = {
    text: "Qual?",
    buttonText: "Ver opções",
    sections: [{ title: "A", rows: [row("1")] }],
  };
  const accepts = (body: object): boolean =>
    list.safeParse({ ...valid, ...body }).success;

  it("takes 10 options in all, in up to 10 sections", () => {
    const body = {
      text: "x".repeat(4096),
      buttonText: "b".repeat(20),
      sections: Array.from({ length: 10 }, (_, index) => ({
        title: "s".repeat(24),
        rows: [
          {
            id: `${index}${"i".repeat(199)}`.slice(0, 200),
            title: "t".repeat(24),
            description: "d".repeat(72),
          },
        ],
      })),
    };
    expect(list.parse(body)).toEqual(body);
  });

  it.each<[string, object]>([
    ["no section", { sections: [] }],
    [
      "11 sections",
      {
        sections: Array.from({ length: 11 }, (_, index) => ({
          title: "A",
          rows: [row(String(index))],
        })),
      },
    ],
    [
      "11 options in all",
      {
        sections: [
          { title: "A", rows: ["1", "2", "3", "4", "5", "6"].map(row) },
          { title: "B", rows: ["7", "8", "9", "10", "11"].map(row) },
        ],
      },
    ],
    ["a section without options", { sections: [{ title: "A", rows: [] }] }],
    // Meta requires it.
    ["a section without a title", { sections: [{ rows: [row("1")] }] }],
    [
      "a longer section title",
      { sections: [{ title: "s".repeat(25), rows: [row("1")] }] },
    ],
    [
      "a longer option title",
      {
        sections: [{ title: "A", rows: [{ id: "1", title: "t".repeat(25) }] }],
      },
    ],
    [
      "a longer option id",
      {
        sections: [{ title: "A", rows: [{ id: "i".repeat(201), title: "T" }] }],
      },
    ],
    [
      "a longer description",
      {
        sections: [
          {
            title: "A",
            rows: [{ id: "1", title: "T", description: "d".repeat(73) }],
          },
        ],
      },
    ],
    [
      "two options with the same id",
      {
        sections: [
          { title: "A", rows: [row("1")] },
          { title: "B", rows: [row("1")] },
        ],
      },
    ],
    ["no button", { buttonText: undefined }],
    ["a longer button", { buttonText: "b".repeat(21) }],
    ["a longer body", { text: "x".repeat(4097) }],
  ])("refuses %s", (_name, body) => {
    expect(accepts(body)).toBe(false);
  });
});

describe("linkButtonShape (Meta's cta_url)", () => {
  const valid = {
    text: "Seu pedido",
    buttonText: "Acompanhar",
    url: "https://x.test/p",
  };
  const accepts = (body: object): boolean =>
    linkButton.safeParse({ ...valid, ...body }).success;

  it("takes an https link", () => {
    expect(linkButton.parse({ ...valid, header: "H", footer: "F" })).toEqual({
      ...valid,
      header: "H",
      footer: "F",
    });
    expect(accepts({ url: "HTTPS://x.test/p" })).toBe(true);
  });

  it.each<[string, object]>([
    ["http", { url: "http://x.test/p" }],
    ["a script", { url: "javascript:alert(1)" }],
    ["no link", { url: undefined }],
    ["not a link", { url: "pedido" }],
    ["a longer link", { url: `https://x.test/${"a".repeat(2048)}` }],
    ["a longer button", { buttonText: "b".repeat(21) }],
    ["a longer body", { text: "x".repeat(1025) }],
  ])("refuses %s", (_name, body) => {
    expect(accepts(body)).toBe(false);
  });
});

describe("channel content DTOs ↔ @pingo/shared-types", () => {
  it("read exactly the shapes the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`.
    expectTypeOf<
      z.output<typeof sharedLocationField>
    >().toMatchTypeOf<SharedLocation>();
    expectTypeOf<
      z.output<typeof sharedContactsField>[number]
    >().toEqualTypeOf<SharedContact>();
    expectTypeOf<z.output<typeof buttons>>().toMatchTypeOf<SendButtons>();
    expectTypeOf<z.output<typeof list>>().toMatchTypeOf<SendList>();
    expectTypeOf<z.output<typeof linkButton>>().toMatchTypeOf<SendLinkButton>();
  });
});
