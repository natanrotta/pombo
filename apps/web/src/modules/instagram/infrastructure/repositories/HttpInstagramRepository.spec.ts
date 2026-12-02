import { beforeEach, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/core/http/httpClient", () => ({ httpClient: http }));

const { HttpInstagramRepository } = await import("./HttpInstagramRepository");

beforeEach(() => {
  vi.clearAllMocks();
});

const repository = new HttpInstagramRepository();
const interaction = { id: "ix1", deviceId: "d1" };

it("sends with the idempotency key", async () => {
  const input = {
    chatId: "c1",
    message: { type: "text" as const, text: "oi" },
  };
  await repository.send("d1", input, "key-1");
  expect(http.post).toHaveBeenCalledWith(
    "/instagram/devices/d1/messages",
    input,
    {
      headers: { "Idempotency-Key": "key-1" },
    },
  );
});

it("lists the interactions with a POST, and acts on one under its device", async () => {
  await repository.listInteractions({ kind: "MENTION", before: "b" });
  await repository.reply(interaction, { kind: "PRIVATE", text: "oi" }, "key-2");
  await repository.hide(interaction, true);

  expect(http.post.mock.calls.map(([url, body]) => [url, body])).toEqual([
    ["/instagram/interactions/list", { kind: "MENTION", before: "b" }],
    [
      "/instagram/devices/d1/interactions/ix1/reply",
      { kind: "PRIVATE", text: "oi" },
    ],
    ["/instagram/devices/d1/interactions/ix1/hide", { hidden: true }],
  ]);
  expect(http.post.mock.calls[1][2]).toEqual({
    headers: { "Idempotency-Key": "key-2" },
  });
});

it("uploads the raw file with its type and an ASCII name", async () => {
  const file = new File(["x"], "foto ção.png", { type: "image/png" });
  const controller = new AbortController();
  await repository.uploadImage("d1", file, "image/png", {
    onProgress: vi.fn(),
    signal: controller.signal,
  });
  const [url, body, config] = http.post.mock.calls[0];
  expect(url).toBe("/instagram/devices/d1/media");
  expect(body).toBe(file);
  expect(config.headers).toEqual({
    "Content-Type": "image/png",
    "X-File-Name": encodeURIComponent("foto ção.png"),
  });
});
