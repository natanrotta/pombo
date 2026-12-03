/** The same as the SQL function `search_fold`: lower case, without accents. */
const FROM = "áàâãäåéèêëíìîïóòôõöúùûüçñý";
const TO = "aaaaaaeeeeiiiiooooouuuucny";

export const searchFold = (value: string): string =>
  [...value.toLowerCase()]
    .map((char) => {
      const at = FROM.indexOf(char);
      return at < 0 ? char : TO[at];
    })
    .join("");

/** The words of a search: letters and digits only, so nothing in it is an
 *  operator of a query. */
export const searchWords = (query: string): string[] =>
  searchFold(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);

/**
 * A full-text query that finds every word, each also as the start of a longer
 * one ("joa silv" finds "João Silva"). `null` when the search has no word
 * of two characters or more.
 */
export const toPrefixQuery = (query: string): string | null => {
  // A single letter is the start of half the words: it finds nothing useful
  // and costs the whole index.
  const words = searchWords(query).filter((word) => word.length >= 2);
  return words.length === 0
    ? null
    : words.map((word) => `${word}:*`).join(" & ");
};

/** A LIKE pattern that finds the search anywhere, with its `%`, `_` and `\`
 *  taken as themselves. */
export const containsPattern = (query: string): string =>
  `%${searchFold(query).replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
