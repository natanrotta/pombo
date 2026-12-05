-- A token may now import, list and tag the account's contacts. Widening the
-- set keeps every existing row valid; going back means dropping the scope from
-- the tokens that have it first.
ALTER TABLE "api_token" DROP CONSTRAINT "api_token_scopes_chk";
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_scopes_chk" CHECK (
  "scopes" IS NOT NULL AND cardinality("scopes") > 0 AND "scopes" <@ ARRAY['read', 'send', 'contacts']::TEXT[]
);
