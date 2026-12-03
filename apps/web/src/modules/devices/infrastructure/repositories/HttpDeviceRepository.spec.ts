import { beforeEach, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({
  delete: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));
vi.mock("@/core/http/httpClient", () => ({ httpClient: http }));

const { HttpDeviceRepository } = await import("./HttpDeviceRepository");

beforeEach(() => {
  vi.clearAllMocks();
});

it("deletes each type of device through its own route", async () => {
  const repository = new HttpDeviceRepository();
  await repository.delete({ id: "a", type: "WHATSAPP" });
  await repository.delete({ id: "b", type: "WHATSAPP_OFFICIAL" });
  await repository.delete({ id: "c", type: "INSTAGRAM" });
  expect(http.delete.mock.calls.map(([url]) => url as unknown)).toEqual([
    "/devices/a",
    "/official/devices/b",
    "/instagram/devices/c",
  ]);
});

it("registers an Instagram account and replaces its token on its own routes", async () => {
  const repository = new HttpDeviceRepository();
  const input = {
    name: "Loja",
    instagramId: "1784140000",
    token: "t".repeat(30),
  };
  await repository.registerInstagram(input);
  await repository.updateInstagramToken("i1", "n".repeat(30));
  await repository.getInstagramSetup();

  expect(http.post).toHaveBeenCalledWith("/instagram/devices", input, {
    timeout: 120_000,
  });
  expect(http.patch).toHaveBeenCalledWith("/instagram/devices/i1/credentials", {
    token: "n".repeat(30),
  });
  expect(http.get.mock.calls[0][0]).toBe("/instagram/setup");
});

it("calls the routes of the login with Facebook", async () => {
  const repository = new HttpDeviceRepository();
  const official = {
    name: "Loja",
    code: "c".repeat(30),
    businessId: "100200",
    phoneId: "300400",
  };
  const instagram = {
    name: "IG",
    instagramId: "17841400000000001",
    accessToken: "a".repeat(30),
  };
  await repository.listSignupNumbers("user-token");
  await repository.signupOfficial(official);
  await repository.listSignupInstagramAccounts("user-token");
  await repository.signupInstagram(instagram);

  expect(http.post).toHaveBeenCalledWith(
    "/official/signup/numbers",
    { accessToken: "user-token" },
    { timeout: 60_000 },
  );
  expect(http.post).toHaveBeenCalledWith("/official/signup", official, {
    timeout: 120_000,
  });
  expect(http.post).toHaveBeenCalledWith(
    "/instagram/signup/accounts",
    { accessToken: "user-token" },
    { timeout: 60_000 },
  );
  expect(http.post).toHaveBeenCalledWith("/instagram/signup", instagram, {
    timeout: 120_000,
  });

  const instagramLogin = {
    name: "",
    code: "the-code",
    redirectUri: "https://app/oauth/instagram",
  };
  await repository.signupInstagramLogin(instagramLogin);
  expect(http.post).toHaveBeenCalledWith(
    "/instagram/signup/instagram-login",
    instagramLogin,
    { timeout: 120_000 },
  );
});

it("renames a device of any type on the one route", async () => {
  await new HttpDeviceRepository().rename("o1", "Loja");
  expect(http.patch).toHaveBeenCalledWith("/devices/o1", { name: "Loja" });
});

it("tests one hook of a device on its own route", async () => {
  await new HttpDeviceRepository().testWebhook("d1", "onReceive");
  expect(http.post).toHaveBeenCalledWith("/devices/d1/webhooks/test", {
    hook: "onReceive",
  });
});

it("starts, lists and cancels history imports on their routes", async () => {
  const repository = new HttpDeviceRepository();
  const signal = new AbortController().signal;
  await repository.startHistorySync("d1");
  await repository.listHistorySyncs({ active: true }, signal);
  await repository.listHistorySyncs({ active: false });
  await repository.cancelHistorySync("s1");

  expect(http.post.mock.calls.map(([url]) => url as unknown)).toEqual([
    "/devices/d1/history-sync",
    "/history-syncs/s1/cancel",
  ]);
  expect(http.get).toHaveBeenNthCalledWith(1, "/history-syncs", {
    params: { active: "true" },
    signal,
  });
  expect(http.get).toHaveBeenNthCalledWith(2, "/history-syncs", {
    params: {},
    signal: undefined,
  });
});
