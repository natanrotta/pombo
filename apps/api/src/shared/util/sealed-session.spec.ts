import { describe, expect, it, vi } from "vitest";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import { SealedSession, SEALED_SESSION_TTL_SECONDS } from "./sealed-session";

function setup() {
  const store = new Map<string, string>();
  const cache = {
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    get: vi.fn(async (key: string) => {
      const value = store.get(key);
      return value === undefined ? null : (JSON.parse(value) as unknown);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  } as unknown as ICacheProvider;
  const cipher: IContentCipher = {
    seal: (context, plaintext) => `${context}|${plaintext}`,
    open: (context, value) =>
      value.startsWith(`${context}|`) ? value.slice(context.length + 1) : null,
    fingerprint: (value) => value,
  };
  return { store, cache, sut: new SealedSession(cache, cipher, "signup") };
}

describe("SealedSession", () => {
  it("keeps the secret sealed, for a while, under a random id", async () => {
    const { store, cache, sut } = setup();
    const id = await sut.save("acc-1", "the-token");

    expect(cache.set).toHaveBeenCalledWith(
      `signup:acc-1:${id}`,
      expect.any(String),
      SEALED_SESSION_TTL_SECONDS,
    );
    expect([...store.values()][0]).not.toBe("the-token");
    await expect(sut.read("acc-1", id)).resolves.toBe("the-token");
  });

  it("opens nothing for another account, nor after it is forgotten", async () => {
    const { sut } = setup();
    const id = await sut.save("acc-1", "the-token");

    await expect(sut.read("acc-2", id)).resolves.toBeNull();
    await sut.forget("acc-1", id);
    await expect(sut.read("acc-1", id)).resolves.toBeNull();
  });
});
