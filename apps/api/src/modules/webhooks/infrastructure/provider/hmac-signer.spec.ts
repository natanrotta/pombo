import { createHmac } from "node:crypto";
import { signWebhook, standardWebhookHeaders } from "./hmac-signer";

describe("signWebhook", () => {
  it("produces a sha256=<hex> HMAC over `${timestamp}.${rawBody}`", () => {
    const rawBody = JSON.stringify({ hello: "world" });
    const timestamp = 1_700_000_000;
    const secret = "device-secret";

    const expected = `sha256=${createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex")}`;

    expect(signWebhook(rawBody, timestamp, secret)).toBe(expected);
  });

  it("changes when the timestamp changes (anti-replay)", () => {
    const body = "{}";
    const a = signWebhook(body, 1, "s");
    const b = signWebhook(body, 2, "s");
    expect(a).not.toBe(b);
  });

  it("changes when the secret changes", () => {
    const body = "{}";
    expect(signWebhook(body, 1, "s1")).not.toBe(signWebhook(body, 1, "s2"));
  });
});

describe("standardWebhookHeaders", () => {
  it("matches the reference example of the specification", () => {
    expect(
      standardWebhookHeaders(
        "msg_p5jXN8AQM9LWM0D4loKWxJek",
        '{"test": 2432232314}',
        1_614_265_330,
        "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
      ),
    ).toEqual({
      "webhook-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
      "webhook-timestamp": "1614265330",
      "webhook-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    });
  });
});
