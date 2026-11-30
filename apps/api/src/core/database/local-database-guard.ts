// Only the databases this repo starts. An exact port keeps out an SSH tunnel
// such as localhost:5432 → staging.
const LOCAL_DATABASES = new Set([
  ...["localhost", "127.0.0.1", "[::1]"].flatMap((host) => [
    `${host}:5442`, // docker-compose.local.yml
    `${host}:5433`, // docker-compose.e2e.yml
  ]),
  "db:5432", // the service name inside docker-compose.local.yml
]);

/**
 * Refuses anything but an explicit `NODE_ENV=local` pointing at a database this
 * repo starts on this machine. `yarn dev` migrates and seeds on every start, and
 * the seed resets a publicly known password: neither may ever reach a shared
 * database through a wrong `.env`.
 */
export function assertLocalDatabase(
  env: Record<string, string | undefined>,
): void {
  const nodeEnv = env["NODE_ENV"];
  if (nodeEnv !== "local") {
    throw new Error(
      `Refusing to touch the database: NODE_ENV must be "local", got "${nodeEnv ?? "(unset)"}". Set NODE_ENV=local in apps/api/.env (and check that your shell does not export another value).`,
    );
  }

  let url: URL;
  try {
    url = new URL(env["DATABASE_URL"] ?? "");
  } catch {
    throw new Error("Refusing to touch the database: invalid DATABASE_URL.");
  }

  // Postgres clients let these parameters override the address in the URL.
  const override = [...url.searchParams.keys()].find((key) =>
    ["host", "hostaddr", "port"].includes(key.toLowerCase()),
  );
  if (override !== undefined) {
    throw new Error(
      `Refusing to touch the database: DATABASE_URL must not set "${override}" as a parameter.`,
    );
  }

  if (!LOCAL_DATABASES.has(url.host)) {
    throw new Error(
      `Refusing to touch the database: "${url.host}" is not one of this repo's local databases.`,
    );
  }
}
