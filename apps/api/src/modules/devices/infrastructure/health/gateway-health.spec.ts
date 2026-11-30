import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockAppConfig } from "@test/mocks";
import { getGatewayHealth } from "./gateway-health";

describe("getGatewayHealth", () => {
  const devices = new InMemoryDevicesRepository();
  const gateway = new FakeWhatsAppGateway();
  devices.seed({ accountId: "a", status: "CONNECTED" });
  devices.seed({ accountId: "b", status: "LOGGED_OUT" });

  let now = Date.parse("2026-01-01T00:00:00Z");
  beforeEach(() => {
    vi.useFakeTimers({ now: (now += 60_000) }); // past the cache
  });

  const health = (WHATSAPP_ENABLED: boolean) => {
    container.registerInstance(
      DI_TOKENS.AppConfig,
      mockAppConfig({ WHATSAPP_ENABLED }),
    );
    container.registerInstance(DI_TOKENS.DevicesRepository, devices);
    container.registerInstance(DI_TOKENS.WhatsAppGateway, gateway);
    return getGatewayHealth();
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    container.clearInstances();
  });

  it("does not hide a dead connector behind the last saved counts", async () => {
    gateway.health = "down";
    expect(await health(true)).toEqual({
      connector: "down",
      devices: { total: 2, connected: 1 },
    });
  });

  it("answers even when the database does not", async () => {
    vi.spyOn(devices, "countInternal").mockRejectedValue(new Error("down"));
    expect(await health(true)).toMatchObject({ devices: null });
  });

  it("many requests do the work only once every 5 seconds", async () => {
    const check = vi.spyOn(gateway, "checkHealth");
    await Promise.all([health(true), health(true)]);
    await health(true);
    expect(check).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    await health(true);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("is null when WhatsApp is off", async () => {
    expect(await health(false)).toBeNull();
  });
});
