import { assertLocalDatabase } from "./local-database-guard";

const LOCAL_URL = "postgresql://postgres:pw@localhost:5442/postgres";

describe("assertLocalDatabase", () => {
  it.each([
    ["local", LOCAL_URL],
    ["local", "postgresql://postgres:e2e@localhost:5433/pombo_e2e"],
    ["local", "postgresql://postgres:pw@127.0.0.1:5442/postgres"],
    ["local", "postgresql://postgres:pw@[::1]:5442/postgres"],
    ["local", "postgresql://postgres:pw@db:5432/postgres?schema=public"],
  ])("allows NODE_ENV=%s on %s", (nodeEnv, url) => {
    expect(() =>
      assertLocalDatabase({ NODE_ENV: nodeEnv, DATABASE_URL: url }),
    ).not.toThrow();
  });

  it.each([undefined, "development", "staging", "production", "test"])(
    "refuses NODE_ENV=%s even on a local database",
    (nodeEnv) => {
      expect(() =>
        assertLocalDatabase({ NODE_ENV: nodeEnv, DATABASE_URL: LOCAL_URL }),
      ).toThrow(/NODE_ENV/);
    },
  );

  it.each([
    "postgresql://pombo:pw@10.8.0.2:5432/pombo",
    "postgresql://pombo:pw@localhost.example.com:5442/pombo",
    "postgresql://pombo:pw@localhost:5432/pombo", // e.g. an SSH tunnel
    "postgresql://pombo:pw@localhost/pombo",
    "postgresql://pombo:pw@db:5433/pombo",
    "postgresql:///pombo",
  ])("refuses %s, which this repo does not start", (url) => {
    expect(() =>
      assertLocalDatabase({ NODE_ENV: "local", DATABASE_URL: url }),
    ).toThrow(/local databases/);
  });

  it.each(["host=10.8.0.2", "HOST=10.8.0.2", "hostaddr=10.8.0.2", "port=5432"])(
    "refuses an address override (%s)",
    (param) => {
      const url = `${LOCAL_URL}?schema=public&${param}`;

      expect(() =>
        assertLocalDatabase({ NODE_ENV: "local", DATABASE_URL: url }),
      ).toThrow(/must not set/);
    },
  );

  it.each([undefined, "", "not-a-url"])(
    "refuses an unusable DATABASE_URL (%s)",
    (url) => {
      expect(() =>
        assertLocalDatabase({ NODE_ENV: "local", DATABASE_URL: url }),
      ).toThrow(/invalid DATABASE_URL/);
    },
  );
});
