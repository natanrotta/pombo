import { expect, it, vi } from "vitest";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/core/http/httpClient", () => ({ httpClient: { post } }));

const { HttpOfficialRepository } = await import("./HttpOfficialRepository");

it("uploads the file itself, with its name in a header", async () => {
  const file = new File(["x"], "conta ção.pdf", { type: "application/pdf" });
  const onProgress = vi.fn();
  const { signal } = new AbortController();
  await new HttpOfficialRepository().uploadMedia(
    "d1",
    file,
    "application/pdf",
    { onProgress, signal },
  );

  const [url, body, config] = post.mock.calls[0];
  expect(url).toBe("/official/devices/d1/media");
  expect(body).toBe(file);
  expect(config).toMatchObject({
    signal,
    timeout: 0,
    headers: {
      "Content-Type": "application/pdf",
      "X-File-Name": "conta%20%C3%A7%C3%A3o.pdf",
    },
  });
  config.onUploadProgress({ progress: 0.4 });
  // The size of the request is not always known.
  config.onUploadProgress({});
  expect(onProgress.mock.calls).toEqual([[0.4], [0]]);
});
