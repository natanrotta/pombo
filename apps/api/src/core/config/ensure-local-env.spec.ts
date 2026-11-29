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
    expect(ensureLocalEnv(root, {})).toBe(true);

    const created = parse(readFileSync(target));
    expect(statSync(target).mode & 0o777).toBe(0o600);
    expect(() => assertLocalDatabase(created)).not.toThrow();
    expect(envSchema.safeParse(created).success).toBe(true);
    expect(created["DEV_QUICK_LOGIN_ENABLED"]).toBe("true");
  });

  it("generates a new secret each time, never the one in the template", () => {
    ensureLocalEnv(root, {});
    const first = parse(readFileSync(target))["JWT_SECRET"];
    rmSync(target);
    ensureLocalEnv(root, {});
    const second = parse(readFileSync(target))["JWT_SECRET"];

    expect(first).not.toBe(second);
    expect([first, second]).not.toContain(
      parse(readFileSync(EXAMPLE))["JWT_SECRET"],
    );
  });

  it("never changes an existing .env", () => {
    writeFileSync(target, "NODE_ENV=production\n");

    expect(ensureLocalEnv(root, {})).toBe(false);
    expect(readFileSync(target, "utf8")).toBe("NODE_ENV=production\n");
  });

  it.each([
    { NODE_ENV: "production" },
    { DATABASE_URL: "postgresql://u:p@10.8.0.2:5432/pingo" },
  ])("creates nothing when the environment already sets %j", (env) => {
    expect(ensureLocalEnv(root, env)).toBe(false);
    expect(existsSync(target)).toBe(false);
  });
});
