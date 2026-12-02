import type { AddressInfo } from "node:net";
import express from "express";
import { ErrorCodes } from "@shared/error";
import { credentialsRateLimit } from "./meta-credentials-rate-limit.middleware";

vi.mock("@core/http/middlewares/rate-limit-store", () => ({
  createRateLimitStore: () => undefined,
}));

describe("credentialsRateLimit", () => {
  it("limits each account by itself", async () => {
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { accountId: req.header("account") } as typeof req.auth;
      next();
    });
    app.post("/", credentialsRateLimit, (_req, res) => res.sendStatus(200));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    const post = (account: string) =>
      fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { account },
      });
    try {
      for (let i = 0; i < 20; i++) expect((await post("a")).status).toBe(200);
      const refused = await post("a");
      expect(refused.status).toBe(429);
      expect(await refused.json()).toMatchObject({
        ok: false,
        error: { code: ErrorCodes.RATE_LIMIT },
      });
      expect((await post("b")).status).toBe(200);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
