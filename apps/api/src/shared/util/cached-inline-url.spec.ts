import { mockStorageProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { cachedInlineUrl, inlineUrlCacheKey } from "./cached-inline-url";

describe("cachedInlineUrl", () => {
  function setup(cacheOpts: { failing?: boolean } = {}) {
    const cache = new InMemoryCacheProvider(cacheOpts);
    const storage = mockStorageProvider();
    storage.getSignedUrl
      .mockResolvedValueOnce("https://storage/1")
      .mockResolvedValueOnce("https://storage/2");
    return { cache, storage };
  }

  it("signs once, then hands out the same link from the cache", async () => {
    const { cache, storage } = setup();
    const set = vi.spyOn(cache, "set");

    expect(await cachedInlineUrl(cache, storage, "avatars/k", 300)).toBe(
      "https://storage/1",
    );
    expect(await cachedInlineUrl(cache, storage, "avatars/k", 300)).toBe(
      "https://storage/1",
    );
    expect(storage.getSignedUrl).toHaveBeenCalledTimes(1);
    expect(storage.getSignedUrl).toHaveBeenCalledWith("avatars/k", 300, {
      disposition: "inline",
    });
    // Cached for less than the link lives, so it is never handed out dying.
    expect(set).toHaveBeenCalledWith(
      inlineUrlCacheKey("avatars/k"),
      JSON.stringify("https://storage/1"),
      240,
    );
  });

  it("a new storage key (a new photo) is signed on its own", async () => {
    const { cache, storage } = setup();
    await cachedInlineUrl(cache, storage, "avatars/v1", 300);
    expect(await cachedInlineUrl(cache, storage, "avatars/v2", 300)).toBe(
      "https://storage/2",
    );
  });

  it("fails open: a cache that throws still signs", async () => {
    const { cache, storage } = setup({ failing: true });
    expect(await cachedInlineUrl(cache, storage, "avatars/k", 300)).toBe(
      "https://storage/1",
    );
    expect(await cachedInlineUrl(cache, storage, "avatars/k", 300)).toBe(
      "https://storage/2",
    );
  });

  it("a corrupt entry is signed again", async () => {
    const { cache, storage } = setup();
    await cache.set(inlineUrlCacheKey("avatars/k"), JSON.stringify({ x: 1 }));
    expect(await cachedInlineUrl(cache, storage, "avatars/k", 300)).toBe(
      "https://storage/1",
    );
  });

  it("a link too short to share is signed every time", async () => {
    const { cache, storage } = setup();
    await cachedInlineUrl(cache, storage, "avatars/k", 60);
    await cachedInlineUrl(cache, storage, "avatars/k", 60);
    expect(storage.getSignedUrl).toHaveBeenCalledTimes(2);
    expect(cache.has(inlineUrlCacheKey("avatars/k"))).toBe(false);
  });
});
