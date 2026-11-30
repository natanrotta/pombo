import { expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ delete: vi.fn() }));
vi.mock("@/core/http/httpClient", () => ({ httpClient: http }));

const { HttpDeviceRepository } = await import("./HttpDeviceRepository");

it("deletes each type of device through its own route", async () => {
  const repository = new HttpDeviceRepository();
  await repository.delete({ id: "a", type: "WHATSAPP" });
  await repository.delete({ id: "b", type: "WHATSAPP_OFFICIAL" });
  expect(http.delete.mock.calls.map(([url]) => url as unknown)).toEqual([
    "/devices/a",
    "/official/devices/b",
  ]);
});
