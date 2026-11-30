import { describe, it, expect } from "vitest";
import { buildPostmanCollection } from "./postmanCollection";

describe("buildPostmanCollection", () => {
  const collection = buildPostmanCollection("https://api.example.com/api/v1");

  it("uses the Postman v2.1 schema and collection-level Bearer auth", () => {
    expect(collection.info.schema).toContain("v2.1.0");
    expect(collection.auth.type).toBe("bearer");
    expect(collection.auth.bearer[0]?.value).toBe("{{token}}");
  });

  it("seeds the environment variables (baseUrl defaulted, others empty)", () => {
    const vars = Object.fromEntries(
      collection.variable.map((v) => [v.key, v.value]),
    );
    expect(vars.baseUrl).toBe("https://api.example.com/api/v1");
    expect(vars).toHaveProperty("token", "");
    expect(vars).toHaveProperty("deviceId", "");
    expect(vars).toHaveProperty("phone", "");
  });

  it("includes list-devices and all 5 send endpoints", () => {
    const requests = collection.item.flatMap((folder) =>
      (folder.item ?? []).map((entry) => ({
        name: entry.name,
        method: entry.request?.method,
        path: entry.request?.url.path.join("/"),
      })),
    );
    const paths = requests.map((r) => r.path);
    expect(paths).toContain("devices");
    for (const type of [
      "send-text",
      "send-image",
      "send-audio",
      "send-video",
      "send-document",
    ]) {
      expect(paths).toContain(`devices/{{deviceId}}/${type}`);
    }
  });

  it("covers the conversations, the updates and the message status", () => {
    const requests = collection.item
      .flatMap((folder) => folder.item ?? [])
      .map(
        ({ request }) => `${request?.method} ${request?.url.path.join("/")}`,
      );
    expect(requests).toEqual(
      expect.arrayContaining([
        "GET devices/{{deviceId}}/updates",
        "POST devices/{{deviceId}}/chats/list",
        "POST devices/{{deviceId}}/chats/messages",
        "POST devices/{{deviceId}}/chats/search",
        "POST devices/{{deviceId}}/chats/read",
        "GET devices/{{deviceId}}/chats/media/{{messageId}}",
        "POST devices/{{deviceId}}/send-chat",
        "GET messages/{{messageId}}",
      ]),
    );
  });

  it("uses the {{phone}} variable in send bodies", () => {
    const sendText = collection.item
      .flatMap((f) => f.item ?? [])
      .find((entry) => entry.name === "Send text");
    expect(sendText?.request?.body).toMatchObject({
      raw: expect.stringContaining("{{phone}}"),
    });
  });

  it("has the requests of the official devices, with their own paths", () => {
    const folder = collection.item.find(({ name }) => name === "Official");
    const requests = (folder?.item ?? []).map(
      ({ request }) => `${request?.method} ${request?.url.path.join("/")}`,
    );
    const device = "official/devices/{{deviceId}}";
    expect(requests).toEqual([
      `GET ${device}/templates`,
      `POST ${device}/messages`,
      `POST ${device}/messages`,
      `POST ${device}/media`,
      `GET ${device}/media/{{messageId}}`,
      "GET official/messages/{{messageId}}",
      `POST ${device}/chats/list`,
      `POST ${device}/chats/messages`,
      `POST ${device}/chats/read`,
    ]);
    const sends = folder?.item?.filter(({ name }) => name.startsWith("Send"));
    for (const send of sends ?? []) {
      expect(send.request?.header).toContainEqual({
        key: "Idempotency-Key",
        value: "{{$guid}}",
      });
    }
  });

  it("uploads the file itself, with its type and name", () => {
    const upload = collection.item
      .flatMap(({ item }) => item ?? [])
      .find(({ name }) => name === "Upload media");
    expect(upload?.request?.body).toEqual({ mode: "file", file: { src: "" } });
    expect(upload?.request?.header.map(({ key }) => key)).toEqual([
      "Content-Type",
      "X-File-Name",
    ]);
  });
});
