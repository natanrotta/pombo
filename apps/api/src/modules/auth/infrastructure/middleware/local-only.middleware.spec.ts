import { Request, Response } from "express";
import { NotFoundError } from "@shared/error";

// Read on every request, so each case flips a mutable copy.
vi.mock("@core/config", async (importOriginal) => {
  const actual = (await importOriginal()) as { env: object };
  return { ...actual, env: { ...actual.env } };
});

import { env } from "@core/config";
import { localOnlyMiddleware } from "./local-only.middleware";

function run({
  remoteAddress = "127.0.0.1",
  headers = { host: "localhost:4444" } as Record<string, string>,
} = {}) {
  const next = vi.fn();
  const req = { socket: { remoteAddress }, headers } as unknown as Request;
  localOnlyMiddleware(req, {} as Response, next);
  return next;
}

describe("localOnlyMiddleware", () => {
  beforeEach(() => {
    Object.assign(env, { NODE_ENV: "local", DEV_QUICK_LOGIN_ENABLED: true });
  });

  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])(
    "lets a connection from %s through",
    (remoteAddress) => {
      expect(run({ remoteAddress })).toHaveBeenCalledWith();
    },
  );

  it.each(["localhost", "LOCALHOST:4444", "127.0.0.1:4444", "[::1]:4444"])(
    "accepts the local Host header %s",
    (host) => {
      expect(run({ headers: { host } })).toHaveBeenCalledWith();
    },
  );

  it.each(["192.168.0.20", "::ffff:192.168.0.20", "172.18.0.1", ""])(
    "hides the routes from the remote address %j, whatever the headers claim",
    (remoteAddress) => {
      const headers = {
        host: "localhost:4444",
        "x-forwarded-for": "127.0.0.1",
      };

      expect(() => run({ remoteAddress, headers })).toThrow(NotFoundError);
    },
  );

  it.each([
    "evil.example:4444",
    "localhost.evil.example",
    "192.168.0.20:4444",
    "",
  ])("hides the routes from the Host header %j (DNS rebinding)", (host) => {
    const headers = { host, "x-forwarded-host": "localhost" };

    expect(() => run({ headers })).toThrow(NotFoundError);
  });

  it.each([
    "forwarded",
    "via",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-real-ip",
  ])("hides the routes from a tunnel, which sends %s", (header) => {
    const headers = { host: "localhost:4000", [header]: "127.0.0.1" };

    expect(() => run({ headers })).toThrow(NotFoundError);
  });

  it.each([
    ["local", false],
    ["development", true],
    ["staging", true],
    ["production", true],
    ["test", true],
  ])(
    "hides the routes when NODE_ENV=%s and the flag is %s",
    (nodeEnv, flag) => {
      Object.assign(env, { NODE_ENV: nodeEnv, DEV_QUICK_LOGIN_ENABLED: flag });

      expect(() => run()).toThrow(NotFoundError);
    },
  );
});
