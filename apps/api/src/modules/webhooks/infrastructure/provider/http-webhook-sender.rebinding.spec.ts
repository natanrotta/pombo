import type { LookupAddress } from "node:dns";
import { HttpWebhookSender } from "./http-webhook-sender";
import { makeWebhookDelivery } from "@modules/webhooks/test/webhook-delivery.factory";
import { mockAppConfig } from "@test/mocks";

// The real guard and the real `fetch`: only the resolver is played. The
// up-front check asks `dns/promises`, the socket asks `dns` itself.
const { upFront, atConnect } = vi.hoisted(() => ({
  upFront: vi.fn<() => Promise<LookupAddress[]>>(),
  atConnect: vi.fn<() => LookupAddress[]>(),
}));
vi.mock("node:dns/promises", () => ({ lookup: upFront }));
vi.mock("node:dns", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  lookup: (
    _host: string,
    _options: unknown,
    callback: (error: null, addresses: LookupAddress[]) => void,
  ) => callback(null, atConnect()),
}));

describe("HttpWebhookSender · DNS rebinding", () => {
  const sut = new HttpWebhookSender(mockAppConfig());
  const send = () =>
    sut.send({
      url: "https://rebind.customer.example/hook",
      secret: "s",
      receiverSecret: null,
      event: makeWebhookDelivery().event!,
    });

  it.each([
    ["the metadata IP", "169.254.169.254", 4],
    ["loopback", "127.0.0.1", 4],
    ["an IPv4-mapped IPv6", "::ffff:10.0.0.1", 6],
    ["a ULA", "fd00::1", 6],
  ])(
    "refuses a host that answers public first and %s at connect",
    async (_, address, family) => {
      upFront.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
      atConnect.mockReturnValue([{ address, family }]);

      const result = await send();

      expect(upFront).toHaveBeenCalled();
      expect(atConnect).toHaveBeenCalled();
      // The guard let it through: the connection is what refused it, before
      // any socket (a refused socket would be retried).
      expect(result).toEqual({
        ok: false,
        error: "network_error",
        retryable: false,
        statusCode: null,
      });
    },
  );

  it("refuses a mixed answer at connect too", async () => {
    upFront.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    atConnect.mockReturnValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ]);

    expect(await send()).toMatchObject({
      ok: false,
      error: "network_error",
      retryable: false,
    });
  });
});
