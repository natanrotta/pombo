import { makeDeadLetter } from "@modules/queues/test/dead-letter.factory";
import { mockDeadLettersRepository } from "@modules/queues/test/mock-dead-letters.repository";
import { DiscardDeadLetterUseCase } from "./discard-dead-letter.use-case";

describe("DiscardDeadLetterUseCase", () => {
  let deadLetters: ReturnType<typeof mockDeadLettersRepository>;
  let sut: DiscardDeadLetterUseCase;
  const letter = makeDeadLetter();

  beforeEach(() => {
    deadLetters = mockDeadLettersRepository();
    deadLetters.list.mockImplementation(async ({ id }) =>
      id === letter.id ? [letter] : [],
    );
    sut = new DiscardDeadLetterUseCase(deadLetters);
  });

  it("discards it with the reason", async () => {
    const before = Date.now();
    await sut.execute(letter.id, "  the customer left ");
    expect(deadLetters.discard).toHaveBeenCalledWith(
      letter,
      "the customer left",
      expect.any(Date),
    );
    const at = deadLetters.discard.mock.calls[0]![2].getTime();
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it.each(["", "   "])("refuses the reason %j", async (note) => {
    await expect(sut.execute(letter.id, note)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(deadLetters.discard).not.toHaveBeenCalled();
  });

  it("reports one that does not exist, or is over", async () => {
    await expect(sut.execute("unknown", "why")).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(deadLetters.discard).not.toHaveBeenCalled();
  });
});
