/**
 * Whether a token limited to `allowed` (phones as digits, or chat ids) may act
 * on somebody known by `identities`. An empty list means no limit.
 */
export const isAllowedRecipient = (
  allowed: string[],
  identities: (string | null)[],
): boolean =>
  allowed.length === 0 ||
  identities.some((id) => id !== null && allowed.includes(id));
