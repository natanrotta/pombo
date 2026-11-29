import { ListApiTokensUseCase } from "./list-api-tokens.use-case";
import { makeApiTokenData } from "@modules/account/test/api-token.factory";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";

describe("ListApiTokensUseCase", () => {
  it("lists only this account's active tokens, without their hash", async () => {
    const tokens = new InMemoryApiTokenRepository();
    const create = (accountId: string, name: string) =>
      tokens.create(
        makeApiTokenData({ accountId, name, tokenHash: `hash-${name}` }),
      );
    await create("a", "ativo");
    await tokens.revoke("a", (await create("a", "revogado")).id);
    await create("b", "outro");

    const result = await new ListApiTokensUseCase(tokens).execute("a");

    expect(result.map((token) => token.name)).toEqual(["ativo"]);
    expect(JSON.stringify(result)).not.toContain("hash-");
  });
});
