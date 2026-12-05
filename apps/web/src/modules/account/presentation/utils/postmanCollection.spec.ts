import { describe, it, expect } from "vitest";
import { buildPostmanCollection } from "./postmanCollection";

describe("buildPostmanCollection", () => {
  const collection = buildPostmanCollection("https://api.example.com/api/v1");
  const requests = collection.item.flatMap((folder) => folder.item ?? []);
  const named = (name: string) => requests.find((entry) => entry.name === name);

  it("uses the Postman v2.1 schema and collection-level Bearer auth", () => {
    expect(collection.info.schema).toContain("v2.1.0");
    expect(collection.auth.type).toBe("bearer");
    expect(collection.auth.bearer[0]?.value).toBe("{{token}}");
  });

  it("seeds the variables (baseUrl defaulted, others empty)", () => {
    const vars = Object.fromEntries(
      collection.variable.map((v) => [v.key, v.value]),
    );
    expect(vars.baseUrl).toBe("https://api.example.com/api/v1");
    for (const key of [
      "token",
      "deviceId",
      "phone",
      "chatId",
      "messageId",
      "mediaId",
      "interactionId",
      "contactId",
      "tagId",
    ]) {
      expect(vars).toHaveProperty(key, "");
    }
  });

  it("has one folder per resource", () => {
    expect(collection.item.map(({ name }) => name)).toEqual([
      "Devices",
      "Chats",
      "Messages",
      "Media",
      "Templates",
      "Interactions",
      "Contacts",
    ]);
  });

  it("covers every route of the public API, and only those", () => {
    const device = "devices/{{deviceId}}";
    const message = `${device}/messages/{{messageId}}`;
    const interaction = `${device}/interactions/{{interactionId}}`;
    const routes = new Set(
      requests.map(
        ({ request }) => `${request?.method} ${request?.url.path.join("/")}`,
      ),
    );
    expect([...routes].sort()).toEqual(
      [
        "GET devices",
        `GET ${device}/updates`,
        `POST ${device}/chats/list`,
        `POST ${device}/chats/messages`,
        `POST ${device}/chats/search`,
        `POST ${device}/chats/read`,
        `POST ${device}/messages`,
        `GET ${message}`,
        `DELETE ${message}`,
        `POST ${message}/reactions`,
        `GET ${message}/media`,
        "POST media",
        `GET ${device}/templates`,
        `POST ${device}/interactions/list`,
        `GET ${interaction}`,
        `POST ${interaction}/reply`,
        `POST ${interaction}/hide`,
        "POST contacts/import",
        "POST contacts/list",
        "POST contacts/tag",
        "GET tags",
      ].sort(),
    );
  });

  it("every send carries a new Idempotency-Key", () => {
    const sends = requests.filter(
      ({ request }) =>
        request?.method === "POST" &&
        /(\{\{deviceId\}\}\/messages|\/reactions|\/reply)$/.test(
          request.url.raw,
        ),
    );
    expect(sends.length).toBeGreaterThan(4);
    for (const send of sends) {
      expect(send.request?.header).toContainEqual({
        key: "Idempotency-Key",
        value: "{{$guid}}",
      });
    }
  });

  it("sends a file by the id of its upload, and a new chat by phone", () => {
    expect(named("Send a file")?.request?.body).toMatchObject({
      raw: expect.stringContaining('"id": "{{mediaId}}"'),
    });
    expect(named("Send text to a phone")?.request?.body).toMatchObject({
      raw: expect.stringContaining('"phone": "{{phone}}"'),
    });
  });

  it("uploads the file itself, with its type and name", () => {
    const upload = named("Upload a file");
    expect(upload?.request?.body).toEqual({ mode: "file", file: { src: "" } });
    expect(upload?.request?.header.map(({ key }) => key)).toEqual([
      "Content-Type",
      "X-File-Name",
    ]);
  });
});
