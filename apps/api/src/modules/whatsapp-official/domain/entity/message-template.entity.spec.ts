import { makeTemplate } from "../../test/official.factory";

describe("MessageTemplate", () => {
  it("knows its WABA and Meta's id, which its JSON leaves out", () => {
    const template = makeTemplate({
      officialAccountId: "official-account-9",
      metaTemplateId: "meta-9",
    });
    expect(template.officialAccountId).toBe("official-account-9");
    expect(template.metaTemplateId).toBe("meta-9");
    expect(template.toJSON()).not.toHaveProperty("metaTemplateId");
  });

  it("can be sent only when approved", () => {
    expect(makeTemplate().canSend).toBe(true);
    for (const status of [
      "PENDING",
      "REJECTED",
      "PAUSED",
      "DISABLED",
      "REMOVED",
      "SOMETHING_NEW",
    ]) {
      expect(makeTemplate({ status }).canSend).toBe(false);
    }
  });

  it("can be sent only if Pingo knows how to", () => {
    expect(makeTemplate({ components: [{ type: "CAROUSEL" }] }).canSend).toBe(
      false,
    );
    expect(makeTemplate({ category: "AUTHENTICATION" }).canSend).toBe(false);
  });

  it("gives what it takes to send it", () => {
    expect(makeTemplate({ parameterFormat: "NAMED" }).toSend()).toMatchObject({
      name: "order_update",
      language: "pt_BR",
      parameterFormat: "NAMED",
      parts: { body: "Oi {{1}}" },
    });
  });

  it("serializes what there is to show", () => {
    const template = makeTemplate({
      id: "t-1",
      quality: "GREEN",
      components: [
        { type: "HEADER", format: "DOCUMENT" },
        {
          type: "BODY",
          text: "Oi {{1}}",
          example: { body_text: [["Ana"]] },
        },
        { type: "FOOTER", text: "Loja" },
        { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Sim" }] },
      ],
    });
    expect(template.toJSON()).toEqual({
      id: "t-1",
      name: "order_update",
      language: "pt_BR",
      category: "UTILITY",
      status: "APPROVED",
      quality: "GREEN",
      rejectedReason: null,
      canSend: true,
      header: null,
      headerMedia: "document",
      body: "Oi {{1}}",
      footer: "Loja",
      buttons: ["Sim"],
      variables: [
        { key: "body.1", component: "body", label: "1", example: "Ana" },
      ],
      updatedAt: "2025-01-01T00:00:00.000Z",
    });
  });
});
