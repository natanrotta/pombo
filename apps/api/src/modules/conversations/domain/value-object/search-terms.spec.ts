import {
  containsPattern,
  searchFold,
  searchWords,
  toPrefixQuery,
} from "./search-terms";

describe("search terms", () => {
  it("folds case and accents as the database does", () => {
    expect(searchFold("João CONCEIÇÃO Ñandú")).toBe("joao conceicao nandu");
  });

  it("keeps only letters and digits as words", () => {
    expect(searchWords("  olá, (mundo) & 'x' | !1 ")).toEqual([
      "ola",
      "mundo",
      "x",
      "1",
    ]);
  });

  it("finds every word, each also as a prefix", () => {
    expect(toPrefixQuery("João Silv")).toBe("joao:* & silv:*");
    expect(toPrefixQuery("ab:* | !cd")).toBe("ab:* & cd:*");
    expect(toPrefixQuery(" &|! ")).toBeNull();
  });

  it("leaves out the words of a single letter, which find half of everything", () => {
    expect(toPrefixQuery("a casa e o carro")).toBe("casa:* & carro:*");
    expect(toPrefixQuery("a b")).toBeNull();
  });

  it("a LIKE pattern takes its wildcards as themselves", () => {
    expect(containsPattern("Ana")).toBe("%ana%");
    expect(containsPattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});
