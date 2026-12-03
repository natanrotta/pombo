import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockAppConfig } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { CachedDevicesRepository } from "./cached-devices.repository";

const setup = (cacheOpts: { failing?: boolean } = {}) => {
  const inner = new InMemoryDevicesRepository();
  const cache = new InMemoryCacheProvider(cacheOpts);
  const sut = new CachedDevicesRepository(inner, cache, mockAppConfig());
  const device = inner.seed({ id: "d1", accountId: "a1" });
  const findRef = vi.spyOn(inner, "findRef");
  return { inner, cache, sut, device, findRef };
};

describe("CachedDevicesRepository", () => {
  it("findRef: the second call is served from the cache", async () => {
    const { sut, cache, findRef } = setup();

    expect(await sut.findRef("a1", "d1")).toEqual({
      id: "d1",
      accountId: "a1",
      type: "WHATSAPP",
    });
    expect(cache.has("device-ref:d1")).toBe(true);
    expect(await sut.findRef("a1", "d1")).toEqual({
      id: "d1",
      accountId: "a1",
      type: "WHATSAPP",
    });
    expect(findRef).toHaveBeenCalledTimes(1);
  });

  it("findRef: a cached device of another account is not found (R1)", async () => {
    const { sut, findRef } = setup();
    await sut.findRef("a1", "d1");

    expect(await sut.findRef("a2", "d1")).toBeNull();
    expect(findRef).toHaveBeenCalledTimes(1);
  });

  it("findRef: a miss for another account caches nothing", async () => {
    const { sut, cache } = setup();
    expect(await sut.findRef("a2", "d1")).toBeNull();
    expect(cache.has("device-ref:d1")).toBe(false);
    expect(await sut.findRef("a1", "d1")).not.toBeNull();
  });

  it("delete evicts the ref: the device is gone on the next read", async () => {
    const { sut, cache } = setup();
    await sut.findRef("a1", "d1");

    await sut.delete("a1", "d1");

    expect(cache.has("device-ref:d1")).toBe(false);
    expect(await sut.findRef("a1", "d1")).toBeNull();
  });

  it("a delete that fails keeps the ref", async () => {
    const { sut, cache } = setup();
    await sut.findRef("a1", "d1");

    await expect(sut.delete("a2", "d1")).rejects.toThrow();
    expect(cache.has("device-ref:d1")).toBe(true);
  });

  it("rename and updateWebhooks change no ref, and leave it", async () => {
    const { sut, cache } = setup();
    await sut.findRef("a1", "d1");

    await sut.rename("a1", "d1", "New name");
    await sut.updateWebhooks("a1", "d1", { onSend: null });

    expect(cache.has("device-ref:d1")).toBe(true);
  });

  it("a corrupt entry is reloaded", async () => {
    const { sut, cache, findRef } = setup();
    await cache.set("device-ref:d1", JSON.stringify({ id: "d1", type: "X" }));

    expect(await sut.findRef("a1", "d1")).not.toBeNull();
    expect(findRef).toHaveBeenCalledTimes(1);
  });

  it("fails open when the cache throws", async () => {
    const { sut, findRef } = setup({ failing: true });

    expect(await sut.findRef("a1", "d1")).not.toBeNull();
    await sut.delete("a1", "d1");
    expect(findRef).toHaveBeenCalledTimes(1);
  });

  it("never caches the device itself, which carries the status", async () => {
    const { sut, cache, inner } = setup();
    const findAny = vi.spyOn(inner, "findAny");

    await sut.findAny("a1", "d1");
    await sut.list("a1");
    await sut.findByIdInternal("d1");

    expect(findAny).toHaveBeenCalledTimes(1);
    expect(cache.calls.set).toBe(0);
  });
});
