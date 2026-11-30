import { DevImpersonateDTOSchema } from "./dev-login.dto";

describe("DevImpersonateDTOSchema", () => {
  it("accepts a user id", () => {
    const userId = "3f0d5f0e-8a3c-4b1e-9d52-0c5f7f6f1a11";

    expect(DevImpersonateDTOSchema.parse({ userId })).toEqual({ userId });
  });

  it.each([{}, { userId: "" }, { userId: "demo@example.com" }])(
    "rejects %j",
    (body) => {
      expect(DevImpersonateDTOSchema.safeParse(body).success).toBe(false);
    },
  );
});
