import {
  isComplete,
  readTemplate,
  type TemplateToSend,
  toTemplateContent,
  toTemplateOutgoing,
} from "./template-definition";

const toSend = (
  components: unknown[],
  parameterFormat = "POSITIONAL",
): TemplateToSend => ({
  name: "order_update",
  language: "pt_BR",
  parameterFormat,
  parts: readTemplate("UTILITY", components),
});

const positional = toSend([
  {
    type: "HEADER",
    format: "TEXT",
    text: "Pedido {{1}}",
    example: { header_text: ["123"] },
  },
  {
    type: "BODY",
    text: "Chega {{2}}, {{1}}. Até {{ 2 }}!",
    example: { body_text: [["amanhã", "Ana"]] },
  },
  { type: "FOOTER", text: "Loja" },
  {
    type: "BUTTONS",
    buttons: [
      { type: "QUICK_REPLY", text: "Parar" },
      {
        type: "URL",
        text: "Rastrear",
        url: "https://loja.test/pedidos/{{1}}",
        example: ["https://loja.test/pedidos/abc"],
      },
      { type: "URL", text: "Site", url: "https://loja.test" },
      { type: "PHONE_NUMBER", text: "Ligar", phone_number: "+5511999990000" },
    ],
  },
]);

const positionalValues = {
  "header.1": "777",
  "body.1": "Ana",
  "body.2": "hoje",
  "button.1": "a/b c&d",
};

describe("readTemplate", () => {
  it("says what there is to show and to fill in", () => {
    expect(positional.parts).toEqual({
      header: "Pedido {{1}}",
      headerMedia: null,
      body: "Chega {{2}}, {{1}}. Até {{ 2 }}!",
      footer: "Loja",
      buttons: [
        { text: "Parar", isDynamic: false },
        { text: "Rastrear", isDynamic: true },
        { text: "Site", isDynamic: false },
        { text: "Ligar", isDynamic: false },
      ],
      variables: [
        { key: "header.1", component: "header", label: "1", example: "123" },
        {
          key: "body.2",
          component: "body",
          label: "2",
          example: expect.any(String) as string,
        },
        {
          key: "body.1",
          component: "body",
          label: "1",
          example: expect.any(String) as string,
        },
        {
          key: "button.1",
          component: "button",
          label: "Rastrear",
          example: "https://loja.test/pedidos/abc",
        },
      ],
      isSupported: true,
    });
  });

  it("an example goes with its number, and not with its place in the text", () => {
    const { variables } = readTemplate("UTILITY", [
      {
        type: "BODY",
        text: "Chega {{2}}, {{1}}",
        // Meta's examples are in the order of the numbers.
        example: { body_text: [["Ana", "amanhã"]] },
      },
    ]);
    expect(variables.map(({ label, example }) => [label, example])).toEqual([
      ["2", "amanhã"],
      ["1", "Ana"],
    ]);
  });

  it("reads the named variables, with their examples", () => {
    const { variables } = readTemplate("MARKETING", [
      {
        type: "header",
        format: "text",
        text: "Oi {{first_name}}",
        example: {
          header_text_named_params: [
            { param_name: "first_name", example: "Ana" },
          ],
        },
      },
      {
        type: "body",
        text: "{{product}} por {{price}}, {{product}}",
        example: {
          body_text_named_params: [
            { param_name: "price", example: "R$ 10" },
            { param_name: "product", example: "Café" },
          ],
        },
      },
    ]);
    expect(variables.map(({ key, example }) => [key, example])).toEqual([
      ["header.first_name", "Ana"],
      ["body.product", "Café"],
      ["body.price", "R$ 10"],
    ]);
  });

  it("works without examples", () => {
    const { variables } = readTemplate("UTILITY", [
      { type: "BODY", text: "{{1}}", example: null },
      {
        type: "BUTTONS",
        buttons: [{ type: "URL", text: "Ver", url: "https://x.test/{{1}}" }],
      },
    ]);
    expect(variables.map(({ example }) => example)).toEqual([null, null]);
  });

  it.each([
    ["IMAGE", "image"],
    ["document", "document"],
  ])("the header can be a file: %s", (format, headerMedia) => {
    expect(
      readTemplate("UTILITY", [
        {
          type: "HEADER",
          format,
          example: { header_handle: ["https://scontent.test/x"] },
        },
        { type: "BODY", text: "Oi" },
      ]),
    ).toMatchObject({ header: null, headerMedia, isSupported: true });
  });

  it.each([
    ["a video", { type: "HEADER", format: "VIDEO" }],
    ["a location", { type: "HEADER", format: "LOCATION" }],
    ["a carousel", { type: "CAROUSEL", cards: [] }],
    ["an offer", { type: "LIMITED_TIME_OFFER" }],
    ...["FLOW", "COPY_CODE", "CATALOG", "OTP", "VOICE_CALL"].map(
      (type): [string, object] => [
        `a button ${type}`,
        { type: "BUTTONS", buttons: [{ type, text: "x" }] },
      ],
    ),
    ["something that cannot be read", { text: "no type" }],
  ])("cannot send %s, but shows the rest", (_name, component) => {
    expect(
      readTemplate("UTILITY", [component, { type: "BODY", text: "Oi" }]),
    ).toMatchObject({ body: "Oi", isSupported: false });
  });

  it("cannot send a code of authentication", () => {
    const body = { type: "BODY", text: "{{1}} é o seu código" };
    expect(readTemplate("AUTHENTICATION", [body]).isSupported).toBe(false);
    expect(readTemplate("UTILITY", [body]).isSupported).toBe(true);
  });
});

describe("isComplete", () => {
  const image = toSend([
    { type: "HEADER", format: "IMAGE" },
    { type: "BODY", text: "Oi" },
  ]);
  const headerMedia = { mediaId: "900" };

  it("with everything, and nothing else", () => {
    const { parts } = positional;
    expect(isComplete(parts, { values: positionalValues })).toBe(true);
    expect(isComplete(image.parts, { values: {}, headerMedia })).toBe(true);
    expect(
      isComplete(toSend([{ type: "BODY", text: "Oi" }]).parts, { values: {} }),
    ).toBe(true);
  });

  it.each([
    ["one is missing", { "body.2": undefined }],
    ["one is blank", { "body.2": "  " }],
    ["one is empty", { "body.2": "" }],
    ["there is one more", { "body.3": "x" }],
    ["one has another name", { "body.2": undefined, "body.3": "x" }],
  ])("not when %s", (_name, change) => {
    const values = Object.fromEntries(
      Object.entries({ ...positionalValues, ...change }).filter(
        (pair): pair is [string, string] => pair[1] !== undefined,
      ),
    );
    expect(isComplete(positional.parts, { values })).toBe(false);
  });

  it("not without the file, or with one that it does not have", () => {
    expect(isComplete(image.parts, { values: {} })).toBe(false);
    expect(
      isComplete(positional.parts, { values: positionalValues, headerMedia }),
    ).toBe(false);
  });
});

describe("toTemplateOutgoing", () => {
  it("numbered: in the order of the numbers, and encoded in a URL", () => {
    expect(
      toTemplateOutgoing(positional, { values: positionalValues }),
    ).toEqual({
      type: "template",
      template: {
        name: "order_update",
        language: { code: "pt_BR" },
        components: [
          { type: "header", parameters: [{ type: "text", text: "777" }] },
          {
            type: "body",
            parameters: [
              { type: "text", text: "Ana" },
              { type: "text", text: "hoje" },
            ],
          },
          {
            type: "button",
            sub_type: "url",
            index: "1",
            parameters: [{ type: "text", text: "a%2Fb%20c%26d" }],
          },
        ],
      },
    });
  });

  it("ten comes after two", () => {
    const numbers = Array.from({ length: 10 }, (_, index) => 10 - index);
    const template = toSend([
      { type: "BODY", text: numbers.map((n) => `{{${n}}}`).join(" ") },
    ]);
    const values = Object.fromEntries(
      numbers.map((n) => [`body.${n}`, `v${n}`]),
    );
    const { components } = toTemplateOutgoing(template, { values }).template!;
    expect(components[0]!.parameters.map(({ text }) => text)).toEqual(
      [...numbers].reverse().map((n) => `v${n}`),
    );
  });

  it("named: each one says its name", () => {
    const template = toSend(
      [
        { type: "HEADER", format: "TEXT", text: "Oi {{first_name}}" },
        { type: "BODY", text: "{{product}} por {{price}}" },
      ],
      "NAMED",
    );
    const values = {
      "header.first_name": "Ana",
      "body.price": "R$ 10",
      "body.product": "Café",
    };
    expect(toTemplateOutgoing(template, { values }).template).toMatchObject({
      components: [
        {
          type: "header",
          parameters: [
            { type: "text", parameter_name: "first_name", text: "Ana" },
          ],
        },
        {
          type: "body",
          parameters: [
            { type: "text", parameter_name: "product", text: "Café" },
            { type: "text", parameter_name: "price", text: "R$ 10" },
          ],
        },
      ],
    });
  });

  it.each([
    ["IMAGE", { mediaId: "900" }, { type: "image", image: { id: "900" } }],
    [
      "DOCUMENT",
      { url: "https://x.test/a.pdf" },
      { type: "document", document: { link: "https://x.test/a.pdf" } },
    ],
  ])("the header is a file: %s", (format, headerMedia, parameter) => {
    const template = toSend([
      { type: "HEADER", format },
      { type: "BODY", text: "Oi" },
    ]);
    expect(
      toTemplateOutgoing(template, { values: {}, headerMedia }).template,
    ).toMatchObject({
      components: [{ type: "header", parameters: [parameter] }],
    });
  });

  it("has no components when there is nothing to fill in", () => {
    const template = toSend([{ type: "BODY", text: "Oi" }]);
    expect(
      toTemplateOutgoing(template, { values: {} }).template!.components,
    ).toEqual([]);
  });
});

describe("toTemplateContent", () => {
  it("is the template, already filled in", () => {
    expect(toTemplateContent(positional, { values: positionalValues })).toEqual(
      {
        text: "Chega hoje, Ana. Até hoje!",
        template: {
          name: "order_update",
          header: "Pedido 777",
          footer: "Loja",
          buttons: ["Parar", "Rastrear", "Site", "Ligar"],
        },
      },
    );
  });

  it("never fills in what is inside a value", () => {
    const template = toSend([{ type: "BODY", text: "{{1}} e {{2}}" }]);
    expect(
      toTemplateContent(template, {
        values: { "body.1": "{{2}} $& $1", "body.2": "x" },
      }).text,
    ).toBe("{{2}} $& $1 e x");
  });

  it("has a file only when its header is one", () => {
    const template = toSend([
      { type: "HEADER", format: "IMAGE" },
      { type: "BODY", text: "Oi" },
    ]);
    expect(
      toTemplateContent(template, {
        values: {},
        headerMedia: { mediaId: "900" },
      }),
    ).toEqual({ text: "Oi", template: { name: "order_update" }, media: {} });
  });
});
