import type { Mock } from "vitest";
import { DI_TOKENS } from "@core/container/tokens";
import { ExpireInstagramTokensUseCase } from "@modules/instagram/application/use-case/devices";
import { ExpireOfficialTokensUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import { noTestDatabase } from "@test/database";
import { runDailyTasks } from "./daily";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe.skipIf(noTestDatabase)("runDailyTasks (Postgres)", () => {
  const logger = { info: vi.fn(), error: vi.fn() };

  it("runs in one process at a time", async () => {
    let release!: () => void;
    const held = new Promise<number>((done) => (release = () => done(0)));
    const slow: Record<string, Mock> = { purge: vi.fn(() => held) };
    const quick = () => new Proxy({}, { get: () => vi.fn(async () => 0) });
    registry.set(DI_TOKENS.DeviceEventsRepository, slow);
    for (const token of [
      DI_TOKENS.WebhookDeliveriesRepository,
      DI_TOKENS.EmailVerificationPinRepository,
      DI_TOKENS.PasswordResetTokenRepository,
      DI_TOKENS.ConversationsRepository,
      ExpireOfficialTokensUseCase,
      ExpireInstagramTokensUseCase,
    ]) {
      registry.set(token, quick());
    }

    const first = runDailyTasks(logger);
    await vi.waitFor(() => expect(slow["purge"]).toHaveBeenCalled());
    // Another process, while the first one runs.
    await expect(runDailyTasks(logger)).resolves.toBe(false);
    release();
    await expect(first).resolves.toBe(true);
    // Once it ended, the lock is free again.
    slow["purge"]!.mockResolvedValue(0);
    await expect(runDailyTasks(logger)).resolves.toBe(true);
  });
});
