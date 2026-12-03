import { beforeEach, expect, it, vi } from "vitest";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/core/http/httpClient", () => ({ httpClient: { get, post } }));

const { HttpMessagingRepository } = await import("./HttpMessagingRepository");
const repository = new HttpMessagingRepository();

beforeEach(() => {
  vi.resetAllMocks();
});

it("sends a message of any channel with its key", async () => {
  const input = {
    to: { chatJid: "1@g.us" },
    message: { type: "sticker" as const, media: { id: "u1" } },
  };
  await repository.send("d1", input, "key-1");

  expect(post).toHaveBeenCalledWith("/devices/d1/messages", input, {
    headers: { "Idempotency-Key": "key-1" },
  });
});

it("reads where a send is", async () => {
  const signal = new AbortController().signal;
  await repository.getSent("d1", "m1", signal);

  expect(get).toHaveBeenCalledWith("/devices/d1/messages/m1", { signal });
});

it("uploads a file as its own body, with its name", async () => {
  const file = new File(["x"], "figurinha é.webp", { type: "image/webp" });
  const onProgress = vi.fn();
  const signal = new AbortController().signal;
  await repository.uploadMedia(file, "image/webp", { onProgress, signal });

  const [url, body, config] = post.mock.calls[0];
  expect(url).toBe("/media");
  expect(body).toBe(file);
  expect(config).toMatchObject({
    signal,
    timeout: 0,
    headers: {
      "Content-Type": "image/webp",
      "X-File-Name": "figurinha%20%C3%A9.webp",
    },
  });
  config.onUploadProgress({ progress: 0.5 });
  config.onUploadProgress({});
  expect(onProgress.mock.calls).toEqual([[0.5], [0]]);
});

it("sends a reply to a chat of the inbox", async () => {
  await repository.sendToChat("d1", { chatJid: "9@lid", text: "oi" }, "k");

  expect(post).toHaveBeenCalledWith(
    "/devices/d1/messages/chat",
    { chatJid: "9@lid", text: "oi" },
    { headers: { "Idempotency-Key": "k" } },
  );
});
