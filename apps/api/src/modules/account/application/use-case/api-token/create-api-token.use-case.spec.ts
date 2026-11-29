import { CreateApiTokenUseCase } from "./create-api-token.use-case";
import { hashApiToken } from "@modules/account/application/service/api-token.generator";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";
import { mockLoggerProvider } from "@test/mocks";

describe("CreateApiTokenUseCase", () => {
  const tokens = new InMemoryApiTokenRepository();
  const logger = mockLoggerProvider();
  const sut = new CreateApiTokenUseCase(tokens, logger);
  const create = (name: string) =>
    sut.execute({
      accountId: "a",
      userId: "u",
      name,
      scopes: ["read"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511999990000"],
      allowMediaUrls: true,
    });

  it("returns the clear token once and stores only its hash", async () => {
    const { token, apiToken } = await create("Agente");

    expect(token).toMatch(/^pgo_[0-9a-f]{40}$/);
    expect(JSON.stringify(apiToken)).not.toContain(token);
    expect(apiToken).toMatchObject({
      name: "Agente",
      scopes: ["read"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511999990000"],
      allowMediaUrls: true,
    });
    const stored = await tokens.findActiveByHash(hashApiToken(token));
    expect(stored?.id).toBe(apiToken.id);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(token);
  });

  it("does not revoke the other tokens", async () => {
    const before = (await tokens.list("a")).length;
    await create("Outro");
    expect(await tokens.list("a")).toHaveLength(before + 1);
  });
});
