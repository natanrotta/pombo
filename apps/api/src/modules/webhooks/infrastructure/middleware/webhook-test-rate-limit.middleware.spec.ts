import type { AddressInfo } from "node:net";
import express from "express";
import { ErrorCodes } from "@shared/error";
import { webhookTestRateLimit } from "./webhook-test-rate-limit.middleware";

vi.mock("@core/http/middlewares/rate-limit-store", () => ({
  createRateLimitStore: () => undefined,
}));

// The counters outlive a test: each one uses accounts of its own.
describe("webhookTestRateLimit", () => {
  let server: ReturnType<express.Express["listen"]>;
  let post: (account: string, device: string) => Promise<Response>;

  beforeEach(async () => {
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { accountId: req.header("account") } as typeof req.auth;
      next();
    });
    app.post(
      "/devices/:id/test",
      webhookTestRateLimit,
      (_req: express.Request, res: express.Response) => res.sendStatus(200),
    );
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    post = (account, device) =>
      fetch(`http://127.0.0.1:${port}/devices/${device}/test`, {
        method: "POST",
        headers: { account },
      });
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const statuses = async (
    count: number,
    account: string,
    device: (i: number) => string,
  ) => {
    const result: number[] = [];
    for (let i = 0; i < count; i++) {
      result.push((await post(account, device(i))).status);
    }
    return result;
  };

  it("allows 5 tests a minute to each device", async () => {
    expect(await statuses(5, "a1", () => "d1")).toEqual(Array(5).fill(200));
    const refused = await post("a1", "d1");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      ok: false,
      error: { code: ErrorCodes.RATE_LIMIT },
    });
    expect((await post("a1", "d2")).status).toBe(200);
  });

  it("allows 10 tests a minute to each account, whatever the device", async () => {
    expect(await statuses(10, "a2", (i) => `d${i}`)).toEqual(
      Array(10).fill(200),
    );
    expect((await post("a2", "d99")).status).toBe(429);
    expect((await post("b2", "d1")).status).toBe(200);
  });

  it("keeps the devices of two accounts apart", async () => {
    await statuses(5, "a3", () => "d1");
    expect((await post("a3", "d1")).status).toBe(429);
    expect((await post("b3", "d1")).status).toBe(200);
  });
});
