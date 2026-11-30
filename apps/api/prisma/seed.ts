/* eslint-disable no-console -- CLI script: console output is the intended UX */
/**
 * Local seed: the test user every dev environment has.
 *
 *   · email:    demo@example.com
 *   · password: Demo1234!
 *
 * `yarn dev` runs it on every start (`db:prepare`), so it is idempotent: it
 * creates the user, or puts an existing one back in a state that can sign in
 * (password, active, e-mail verified, not deleted). The user's devices,
 * messages and sessions are left alone. It refuses any database that is not
 * local (see src/core/database/local-database-guard.ts).
 */
import "dotenv/config";
import * as bcrypt from "bcrypt";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertLocalDatabase } from "../src/core/database/local-database-guard";

assertLocalDatabase(process.env);

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "Demo1234!";

async function main(): Promise<void> {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: {
      password: passwordHash,
      status: "ACTIVE",
      email_verified: true,
      deleted_at: null,
      account: { update: { deleted_at: null } },
    },
    create: {
      name: "Demo User",
      email: DEMO_EMAIL,
      password: passwordHash,
      status: "ACTIVE",
      email_verified: true,
      language: "pt-BR",
      // Every user belongs to a tenant account (BASELINE R1). MVP is 1:1.
      account: { create: { name: "Demo User" } },
    },
  });

  console.log(`Seeded demo user: ${user.email} (password: ${DEMO_PASSWORD})`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
