import type { AddressInfo } from "node:net";
import express from "express";
import { ErrorCodes } from "@shared/error";
import { templateSyncRateLimit } from "./template-sync-rate-limit.middleware";

vi.mock("@core/http/middlewares/rate-limit-store", () => ({
  createRateLimitStore: () => undefined,
}));

// The counters outlive a test: each one uses accounts of its own.
describe("templateSyncRateLimit", () => {
  let server: ReturnType<express.Express["listen"]>;
  let post: (account: string) => Promise<Response>;

  beforeEach(async () => {
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { accountId: req.header("account") } as typeof req.auth;
      next();
    });
    app.post(
      "/templates/sync",
      templateSyncRateLimit,
      (_req: express.Request, res: express.Response) => res.sendStatus(202),
    );
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    post = (account) =>
      fetch(`http://127.0.0.1:${port}/templates/sync`, {
        method: "POST",
        headers: { account },
      });
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("allows 10 syncs every 10 minutes to each account", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post("a1")).status).toBe(202);
    }
    const refused = await post("a1");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      ok: false,
      error: { code: ErrorCodes.RATE_LIMIT },
    });
  });

  it("keeps the accounts apart", async () => {
    for (let i = 0; i < 10; i++) await post("a2");
    expect((await post("a2")).status).toBe(429);
    expect((await post("b2")).status).toBe(202);
  });
});
