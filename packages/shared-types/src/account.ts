// ------------------------------------------------------------------
// Account — API tokens (`pgo_…`), for `/api/v1` and `/api/mcp`.
// ------------------------------------------------------------------

/** What a token may do. A new token needs at least one. */
export const API_TOKEN_SCOPES = ["read", "send"] as const;

export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** `GET /account/api-tokens` item. Never carries the secret. */
export interface ApiTokenDTO {
  id: string;
  name: string;
  scopes: ApiTokenScope[];
  /** Empty = every device of the account. */
  deviceIds: string[];
  /** Phones (digits) or chat JIDs it may SEND to. Empty = anyone. It does not
   *  limit what it may read. */
  allowedRecipients: string[];
  /** An MCP send may carry a file from a URL. Off by default: whoever tricks the
   *  agent could leak data in the URL that is fetched. */
  allowMediaUrls: boolean;
  /** Display-safe fragment (`pgo_abcd…wxyz`) — never the secret. */
  prefix: string;
  createdAt: string;
  /** Refreshed on a cache miss only, so it lags by up to the cache TTL. */
  lastUsedAt: string | null;
}

/** `POST /account/api-tokens` body. */
export interface CreateApiTokenRequestDTO {
  name: string;
  scopes: ApiTokenScope[];
  deviceIds: string[];
  allowedRecipients: string[];
  allowMediaUrls: boolean;
}

/** `POST /account/api-tokens` 201 — the only time the clear token exists
 *  outside its hash. */
export interface CreateApiTokenResponseDTO {
  token: string;
  apiToken: ApiTokenDTO;
}
