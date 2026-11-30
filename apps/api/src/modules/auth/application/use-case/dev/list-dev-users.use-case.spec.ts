import { ListDevUsersUseCase } from "./list-dev-users.use-case";
import { mockDevUserRepository } from "@test/mocks";

describe("ListDevUsersUseCase", () => {
  it("returns the active users from the dev-only repository", async () => {
    const users = [
      {
        id: "user-1",
        name: "Demo User",
        email: "demo@example.com",
        accountId: "account-1",
        accountName: "Demo User",
        avatarUrl: null,
      },
    ];
    const repository = mockDevUserRepository();
    repository.listActive.mockResolvedValue(users);

    await expect(
      new ListDevUsersUseCase(repository).execute(),
    ).resolves.toEqual(users);
  });
});
