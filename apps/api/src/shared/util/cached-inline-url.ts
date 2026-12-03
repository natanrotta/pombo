import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { type CacheCodec, withCache } from "./with-cache";

/** A cached link is handed out with at least this much of its life left. */
const MIN_LINK_LEFT_SECONDS = 60;

const urlCodec: CacheCodec<string> = {
  serialize: (url) => url,
  deserialize: (raw) => {
    if (typeof raw !== "string") throw new Error("Not a link"); // reloaded
    return raw;
  },
};

/** Where the inline link of a stored file is cached. */
export const inlineUrlCacheKey = (storageKey: string): string =>
  `inline-url:${storageKey}`;

/**
 * A signed inline link to a stored file, the same one for as long as it has
 * `MIN_LINK_LEFT_SECONDS` left. A photo is shown on every row of a list: one
 * stable link lets the browser keep the image, where a new signature on every
 * render made it fetch the bytes again.
 *
 * Keyed by the storage key, which the caller only reaches through a read
 * scoped by account (R1). A new photo is a new key, so a change is never
 * served stale and there is nothing to evict. Fail-open (`withCache`).
 */
export async function cachedInlineUrl(
  cache: ICacheProvider,
  storage: IStorageProvider,
  storageKey: string,
  linkSeconds: number,
): Promise<string> {
  const sign = (): Promise<string> =>
    storage.getSignedUrl(storageKey, linkSeconds, { disposition: "inline" });
  const ttl = linkSeconds - MIN_LINK_LEFT_SECONDS;
  // Too short a link to share: sign every time.
  if (ttl <= 0) return sign();
  const url = await withCache(
    cache,
    inlineUrlCacheKey(storageKey),
    ttl,
    sign,
    urlCodec,
  );
  return url ?? sign();
}
