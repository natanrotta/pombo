import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse } from "dotenv";
import { assertLocalDatabase } from "@core/database/local-database-guard";
import { ensureLocalEnv } from "./ensure-local-env";
import { envSchema } from "./schema";

const EXAMPLE = path.resolve(__dirname, "../../../.env.example");

describe("ensureLocalEnv", () => {
  let root: string;
  let target: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "pingo-env-"));
    target = path.join(root, ".env");
    // The real template, so a change that breaks the first start fails here.
    writeFileSync(path.join(root, ".env.example"), readFileSync(EXAMPLE));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("creates a private .env that boots the API and passes the database guard", () => {
    expect(ensureLocalEnv(root, {})).toEqual([
      "JWT_SECRET",
      "MESSAGE_ENCRYPTION_KEY",
      "CONNECTOR_TOKEN",
    ]);

    const created = parse(readFileSync(target));
    expect(statSync(target).mode & 0o777).toBe(0o600);
    expect(() => assertLocalDatabase(created)).not.toThrow();
    expect(envSchema.safeParse(created).success).toBe(true);
    expect(created["DEV_QUICK_LOGIN_ENABLED"]).toBe("true");
  });

  it.each(["JWT_SECRET", "MESSAGE_ENCRYPTION_KEY", "CONNECTOR_TOKEN"])(
    "generates a new %s each time, never the one in the template",
    (name) => {
      ensureLocalEnv(root, {});
      const first = parse(readFileSync(target))[name];
      rmSync(target);
      ensureLocalEnv(root, {});
      const second = parse(readFileSync(target))[name];

      expect(first).not.toBe(second);
      expect([first, second]).not.toContain(parse(readFileSync(EXAMPLE))[name]);
    },
  );

  it("appends only the newer secrets to an older local .env, once", () => {
    const older = "NODE_ENV=local\nJWT_SECRET=mine # keep";
    writeFileSync(target, older);

    expect(ensureLocalEnv(root, {})).toEqual([
      "MESSAGE_ENCRYPTION_KEY",
      "CONNECTOR_TOKEN",
    ]);
    const updated = readFileSync(target, "utf8");
    expect(updated.startsWith(`${older}\n`)).toBe(true);
    expect(
      Buffer.from(parse(updated)["MESSAGE_ENCRYPTION_KEY"]!, "base64"),
    ).toHaveLength(32);

    expect(ensureLocalEnv(root, {})).toEqual([]);
    expect(readFileSync(target, "utf8")).toBe(updated);
  });

  it("never touches a .env that is not local", () => {
    writeFileSync(target, "NODE_ENV=production\n");

    expect(ensureLocalEnv(root, {})).toEqual([]);
    expect(readFileSync(target, "utf8")).toBe("NODE_ENV=production\n");
  });

  it.each([
    { NODE_ENV: "production" },
    { DATABASE_URL: "postgresql://u:p@10.8.0.2:5432/pingo" },
  ])("creates nothing when the environment already sets %j", (env) => {
    expect(ensureLocalEnv(root, env)).toEqual([]);
    expect(existsSync(target)).toBe(false);
  });
});
