import { envSchema } from ".";
import { officialSchema } from "./official.schema";

const BASE = {
  DATABASE_URL: "postgresql://localhost:5432/test",
  JWT_SECRET: "0123456789abcdef0123456789abcdef",
  MESSAGE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};
const OFFICIAL = {
  WHATSAPP_OFFICIAL_ENABLED: "true",
  META_APP_ID: "1234567890",
  META_APP_SECRET: "0123456789abcdef",
  META_WEBHOOK_VERIFY_TOKEN: "fedcba9876543210fedcba9876543210",
  OFFICIAL_CREDENTIALS_KEY: Buffer.alloc(32, 2).toString("base64"),
};
const REQUIRED = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_WEBHOOK_VERIFY_TOKEN",
  "OFFICIAL_CREDENTIALS_KEY",
] as const;

const issuesOf = (env: Record<string, string | undefined>): string[] =>
  envSchema
    .safeParse({ ...BASE, ...env })
    .error?.issues.map(({ path }) => String(path[0])) ?? [];

describe("officialSchema", () => {
  it("is off by default, and then needs nothing", () => {
    expect(officialSchema.parse({})).toEqual({
      WHATSAPP_OFFICIAL_ENABLED: false,
      INSTAGRAM_ENABLED: false,
      META_GRAPH_API_VERSION: "v27.0",
      META_GRAPH_BASE_URL: "https://graph.facebook.com",
      INSTAGRAM_GRAPH_BASE_URL: "https://graph.instagram.com",
      INSTAGRAM_OAUTH_BASE_URL: "https://api.instagram.com",
      API_PUBLIC_URL: "http://localhost:4444",
    });
    expect(issuesOf({ NODE_ENV: "production" })).toEqual([]);
  });

  it.each([
    ["META_APP_ID", "my-app"],
    ["META_APP_SECRET", "short"],
    ["META_WEBHOOK_VERIFY_TOKEN", "short"],
    ["OFFICIAL_CREDENTIALS_KEY", "b".repeat(43)],
    ["OFFICIAL_CREDENTIALS_KEY", Buffer.alloc(16, 1).toString("base64")],
    ["META_GRAPH_API_VERSION", "27.0"],
    ["META_GRAPH_API_VERSION", "v27"],
    ["META_GRAPH_BASE_URL", "graph.facebook.com"],
    ["API_PUBLIC_URL", "localhost"],
  ])("refuses %s=%s", (name, value) => {
    expect(officialSchema.safeParse({ [name]: value }).success).toBe(false);
  });
});

describe("envSchema, with the official API on", () => {
  it.each(["local", "test", "staging", "production"])(
    "accepts real values with NODE_ENV=%s",
    (NODE_ENV) => {
      expect(issuesOf({ ...OFFICIAL, NODE_ENV })).toEqual([]);
    },
  );

  it.each(REQUIRED)("requires %s, everywhere", (name) => {
    for (const NODE_ENV of ["local", "production"]) {
      expect(issuesOf({ ...OFFICIAL, NODE_ENV, [name]: undefined })).toEqual([
        name,
      ]);
    }
  });

  it.each(REQUIRED)("an empty %s is the same as none", (name) => {
    for (const NODE_ENV of ["local", "production"]) {
      const env = { ...OFFICIAL, NODE_ENV, [name]: "" };
      expect(issuesOf(env)).toEqual([name]);
      expect(issuesOf({ ...env, WHATSAPP_OFFICIAL_ENABLED: "false" })).toEqual(
        [],
      );
    }
  });

  it("only gives tokens to a Meta over https once deployed", () => {
    const issues = (NODE_ENV: string) =>
      issuesOf({
        ...OFFICIAL,
        NODE_ENV,
        META_GRAPH_BASE_URL: "http://localhost:9999",
      });
    expect(issues("local")).toEqual([]);
    expect(issues("production")).toEqual(["META_GRAPH_BASE_URL"]);
  });

  it("reports everything that is missing at once", () => {
    expect(issuesOf({ WHATSAPP_OFFICIAL_ENABLED: "true" })).toEqual([
      ...REQUIRED,
    ]);
  });

  it.each([
    ["META_APP_SECRET", "replace-with-the-app-secret"],
    ["META_APP_SECRET", "<META_APP_SECRET_OF_YOUR_APP>"],
    ["META_WEBHOOK_VERIFY_TOKEN", "replace-with-32-or-more-random-characters"],
    ["OFFICIAL_CREDENTIALS_KEY", `${"A".repeat(43)}=`],
  ])("accepts the template's %s=%s only locally", (name, value) => {
    const issues = (NODE_ENV: string, enabled = "true") =>
      issuesOf({
        ...OFFICIAL,
        WHATSAPP_OFFICIAL_ENABLED: enabled,
        NODE_ENV,
        [name]: value,
      });
    for (const NODE_ENV of ["local", "test"]) {
      expect(issues(NODE_ENV)).toEqual([]);
    }
    for (const NODE_ENV of ["development", "staging", "production"]) {
      expect(issues(NODE_ENV)).toEqual([name]);
      expect(issues(NODE_ENV, "false")).toEqual([]);
    }
  });

  it("never repeats a secret in what it reports", () => {
    const { error } = envSchema.safeParse({
      ...BASE,
      ...OFFICIAL,
      NODE_ENV: "production",
      META_APP_SECRET: "replace-with-the-app-secret",
    });
    expect(JSON.stringify(error?.issues)).not.toContain("replace-with");
  });
});

describe("envSchema, with Instagram on", () => {
  const INSTAGRAM = {
    ...OFFICIAL,
    WHATSAPP_OFFICIAL_ENABLED: "false",
    INSTAGRAM_ENABLED: "true",
  };

  it.each(REQUIRED)("requires %s too: it is the same Meta app", (name) => {
    expect(issuesOf({ ...INSTAGRAM, [name]: undefined })).toEqual([name]);
  });

  it("only gives tokens to Instagram's API over https once deployed", () => {
    const env = {
      ...INSTAGRAM,
      INSTAGRAM_GRAPH_BASE_URL: "http://localhost:9",
    };
    expect(issuesOf({ ...env, NODE_ENV: "local" })).toEqual([]);
    expect(issuesOf({ ...env, NODE_ENV: "production" })).toEqual([
      "INSTAGRAM_GRAPH_BASE_URL",
    ]);
    expect(
      issuesOf({
        ...INSTAGRAM,
        INSTAGRAM_OAUTH_BASE_URL: "http://localhost:9",
        NODE_ENV: "production",
      }),
    ).toEqual(["INSTAGRAM_OAUTH_BASE_URL"]);
  });
});
