import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase } from "@test/database";
import { PrismaEmailVerificationPinRepository } from "./prisma-email-verification-pin-repository";
import { PrismaPasswordResetTokenRepository } from "./prisma-password-reset-token-repository";

describe.skipIf(noTestDatabase)("the purge of expired codes and links", () => {
  let accountId: string;
  let userId: string;
  // Older than anything another spec makes, so only these rows go.
  const old = new Date(Date.UTC(2000, 0, 1));
  const cutoff = new Date(Date.UTC(2000, 0, 2));
  const later = new Date(Date.now() + 60_000);

  beforeEach(async () => {
    const account = await prisma.account.create({ data: { name: "db spec" } });
    accountId = account.id;
    const user = await prisma.user.create({
      data: {
        account_id: accountId,
        name: "Spec",
        email: `${randomUUID()}@example.com`,
      },
    });
    userId = user.id;
  });
  afterEach(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.account.deleteMany({ where: { id: accountId } });
  });

  it("deletes the PINs that expired, used or not, and keeps the others", async () => {
    await prisma.email_verification_pin.createMany({
      data: [
        { user_id: userId, pin_hash: "x", expires_at: old },
        { user_id: userId, pin_hash: "y", expires_at: old, used_at: old },
        { user_id: userId, pin_hash: "z", expires_at: later },
      ],
    });
    expect(
      await new PrismaEmailVerificationPinRepository().purgeExpired(cutoff),
    ).toBe(2);
    expect(
      await prisma.email_verification_pin.findMany({
        where: { user_id: userId },
        select: { pin_hash: true },
      }),
    ).toEqual([{ pin_hash: "z" }]);
  });

  it("deletes the reset links that expired, and keeps the others", async () => {
    await prisma.password_reset_token.createMany({
      data: [
        { user_id: userId, token_hash: randomUUID(), expires_at: old },
        {
          user_id: userId,
          token_hash: "kept-" + randomUUID(),
          expires_at: later,
        },
      ],
    });
    expect(
      await new PrismaPasswordResetTokenRepository().purgeExpired(cutoff),
    ).toBe(1);
    const left = await prisma.password_reset_token.findMany({
      where: { user_id: userId },
    });
    expect(left.map(({ token_hash }) => token_hash.slice(0, 5))).toEqual([
      "kept-",
    ]);
  });
});
