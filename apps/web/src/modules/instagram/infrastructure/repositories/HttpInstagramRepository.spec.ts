import { beforeEach, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock("@/core/http/httpClient", () => ({ httpClient: http }));

const { HttpInstagramRepository } = await import("./HttpInstagramRepository");

beforeEach(() => {
  vi.clearAllMocks();
});

const repository = new HttpInstagramRepository();
const interaction = { id: "ix1", deviceId: "d1" };

it("reads interactions by id with a POST, and acts on one under its device", async () => {
  await repository.getInteractions("d1", ["ix1", "ix2"]);
  await repository.reply(interaction, { kind: "PRIVATE", text: "oi" }, "key-2");
  await repository.hide(interaction, true);

  expect(http.post.mock.calls.map(([url, body]) => [url, body])).toEqual([
    ["/instagram/devices/d1/interactions/by-ids", { ids: ["ix1", "ix2"] }],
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

it("reads more interactions than one call takes in several, and joins them", async () => {
  const ids = Array.from({ length: 205 }, (_, index) => `ix${index}`);
  http.post.mockImplementation((_url: string, body: { ids: string[] }) =>
    Promise.resolve(body.ids.map((id) => ({ id }))),
  );
  const found = await repository.getInteractions("d1", ids);
  expect(
    http.post.mock.calls.map(([, body]) => (body as { ids: string[] }).ids),
  ).toEqual([ids.slice(0, 100), ids.slice(100, 200), ids.slice(200)]);
  expect(found.map(({ id }) => id)).toEqual(ids);
  http.post.mockReset();
});

it("fetches the pictures of a post and of a shared message as files", async () => {
  await repository.previewPost("d1", "1790000");
  await repository.previewMessage("d1", "m1");
  expect(http.get.mock.calls).toEqual([
    ["/instagram/devices/d1/posts/1790000/preview", { responseType: "blob" }],
    ["/instagram/devices/d1/media/m1/preview", { responseType: "blob" }],
  ]);
});
