import { envSchema } from "./schema";

// The REAL contract (schema/index.ts) — not a hand-copied replica. A 32-char
// JWT_SECRET is the floor the auth schema enforces.
const VALID_ENV = {
  DATABASE_URL: "postgresql://localhost:5432/test",
  JWT_SECRET: "0123456789abcdef0123456789abcdef",
  MESSAGE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};

describe("envSchema", () => {
  it("passes with the required fields and fills every default", () => {
    const result = envSchema.safeParse(VALID_ENV);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      NODE_ENV: "local",
      API_PORT: 3333,
      LOG_LEVEL: "info",
      REDIS_HOST: "localhost",
      JWT_EXPIRES_IN: "15m",
      RATE_LIMIT_API_MAX: 120,
      CACHE_API_TOKEN_TTL_SECONDS: 60,
      WHATSAPP_ENABLED: false,
      MESSAGE_RETENTION_DAYS: 7,
      FIRST_CONTACTS_PER_DAY: 5,
    });
  });

  it.each(["local", "development", "staging", "production", "test"])(
    "accepts NODE_ENV=%s",
    (NODE_ENV) => {
      expect(envSchema.safeParse({ ...VALID_ENV, NODE_ENV }).success).toBe(
        true,
      );
    },
  );

  it.each([
    ["MESSAGE_ENCRYPTION_KEY", `${"A".repeat(43)}=`],
    ["CONNECTOR_TOKEN", "replace-with-a-token-of-at-least-32-characters"],
    ["CONNECTOR_TOKEN", "<CONNECTOR_TOKEN_AT_LEAST_32_CHARS>"],
  ])("accepts the template's %s only locally", (name, value) => {
    const parse = (NODE_ENV: string) =>
      envSchema.safeParse({ ...VALID_ENV, NODE_ENV, [name]: value });
    expect(parse("local").success).toBe(true);
    expect(parse("production").error?.issues[0]?.path).toEqual([name]);
  });

  it("refuses an unpadded key, which the connector could not read", () => {
    const MESSAGE_ENCRYPTION_KEY = "b".repeat(43);
    expect(
      envSchema.safeParse({ ...VALID_ENV, MESSAGE_ENCRYPTION_KEY }).success,
    ).toBe(false);
  });

  it.each(["development", "staging", "production"])(
    "refuses to boot with the passwordless login on and NODE_ENV=%s",
    (NODE_ENV) => {
      const env = { ...VALID_ENV, NODE_ENV };
      const result = envSchema.safeParse({
        ...env,
        DEV_QUICK_LOGIN_ENABLED: "true",
      });

      expect(result.error?.issues[0]?.path).toEqual([
        "DEV_QUICK_LOGIN_ENABLED",
      ]);
      expect(
        envSchema.safeParse({ ...env, DEV_QUICK_LOGIN_ENABLED: "false" })
          .success,
      ).toBe(true);
    },
  );

  it("keeps the passwordless login off unless it is turned on", () => {
    expect(envSchema.parse(VALID_ENV).DEV_QUICK_LOGIN_ENABLED).toBe(false);
    expect(
      envSchema.parse({ ...VALID_ENV, DEV_QUICK_LOGIN_ENABLED: "true" })
        .DEV_QUICK_LOGIN_ENABLED,
    ).toBe(true);
  });

  it("rejects an unknown NODE_ENV and an unknown LOG_LEVEL", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, NODE_ENV: "prod" }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({ ...VALID_ENV, LOG_LEVEL: "verbose" }).success,
    ).toBe(false);
  });

  it.each(Object.keys(VALID_ENV))("requires %s", (name) => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, [name]: undefined }).success,
    ).toBe(false);
  });

  it("requires a JWT_SECRET of at least 32 characters", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, JWT_SECRET: "too-short" }).success,
    ).toBe(false);
  });

  it("coerces numeric strings and boolean flags", () => {
    const result = envSchema.safeParse({
      ...VALID_ENV,
      API_PORT: "4000",
      REDIS_PORT: "6389",
      WHATSAPP_ENABLED: "true",
      CONNECTOR_TOKEN: "t".repeat(32),
    });
    expect(result.success).toBe(true);
    expect(result.data?.API_PORT).toBe(4000);
    expect(result.data?.REDIS_PORT).toBe(6389);
    expect(result.data?.WHATSAPP_ENABLED).toBe(true);
  });

  it("leaves every optional integration unset (fail-open)", () => {
    const result = envSchema.safeParse(VALID_ENV);
    expect(result.data?.BUGSNAG_API_KEY).toBeUndefined();
    expect(result.data?.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(result.data?.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(result.data?.RESEND_API_KEY).toBeUndefined();
  });

  it("refuses a 0 rate-limit window/max (would silently disable the limiter)", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, RATE_LIMIT_AUTH_MAX: "0" }).success,
    ).toBe(false);
  });

  it("caps the API-token cache TTL at 300 s (the revocation-propagation window)", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, CACHE_API_TOKEN_TTL_SECONDS: "301" })
        .success,
    ).toBe(false);
  });

  it("caps SHUTDOWN_TIMEOUT_MS at the prod stop grace (60 s)", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, SHUTDOWN_TIMEOUT_MS: "60001" })
        .success,
    ).toBe(false);
    expect(
      envSchema.safeParse({ ...VALID_ENV, SHUTDOWN_TIMEOUT_MS: "60000" })
        .success,
    ).toBe(true);
  });

  it("refuses to turn WhatsApp on without the connector token", () => {
    const result = envSchema.safeParse({
      ...VALID_ENV,
      WHATSAPP_ENABLED: "true",
    });
    expect(result.error?.issues[0]?.path).toEqual(["CONNECTOR_TOKEN"]);
    expect(
      envSchema.safeParse({ ...VALID_ENV, CONNECTOR_TOKEN: "short" }).success,
    ).toBe(false);
  });

  it.each(["", "short", "!".repeat(44), Buffer.alloc(16).toString("base64")])(
    "refuses the encryption key %j",
    (MESSAGE_ENCRYPTION_KEY) => {
      expect(
        envSchema.safeParse({ ...VALID_ENV, MESSAGE_ENCRYPTION_KEY }).success,
      ).toBe(false);
    },
  );

  it("never keeps messages for less than 3 days, and allows reply-only numbers", () => {
    expect(
      envSchema.safeParse({ ...VALID_ENV, MESSAGE_RETENTION_DAYS: "2" })
        .success,
    ).toBe(false);
    expect(
      envSchema.parse({ ...VALID_ENV, FIRST_CONTACTS_PER_DAY: "0" })
        .FIRST_CONTACTS_PER_DAY,
    ).toBe(0);
  });

  it("accepts alerts in production only if they can be sent", () => {
    const issues = (extra: Record<string, string>) =>
      (
        envSchema.safeParse({
          ...VALID_ENV,
          NODE_ENV: "production",
          ...extra,
        }).error?.issues ?? []
      ).map(({ path }) => path[0]);
    const ALERT_EMAIL_TO = "operator@example.com";

    const sender = { RESEND_API_KEY: "re_x", MAIL_FROM: "Pingo <a@b.co>" };

    expect(issues({ ALERT_EMAIL_TO })).toEqual(
      expect.arrayContaining(["RESEND_API_KEY", "MAIL_FROM"]),
    );
    expect(issues({ ALERT_EMAIL_TO, ...sender })).not.toContain(
      "RESEND_API_KEY",
    );
    expect(issues({ ALERT_EMAIL_TO, ...sender })).not.toContain("MAIL_FROM");
    expect(issues({ ALERT_EMAIL_TO: "" })).not.toContain("RESEND_API_KEY");
    expect(issues({ ALERT_EMAIL_TO: "not an address" })).toContain(
      "ALERT_EMAIL_TO",
    );
  });
});
