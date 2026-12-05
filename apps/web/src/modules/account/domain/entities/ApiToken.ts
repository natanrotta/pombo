/**
 * API-token vocabulary for the web module. The wire contract is declared once
 * in `@pingo/shared-types`; these aliases only give it the module's names.
 */
import type {
  ApiTokenDTO,
  CreateApiTokenRequestDTO,
  CreateApiTokenResponseDTO,
} from "@pingo/shared-types";

export type { ApiTokenRecipientRule, ApiTokenScope } from "@pingo/shared-types";

export type ApiToken = ApiTokenDTO;
export type CreateApiTokenInput = CreateApiTokenRequestDTO;
/** Returned once, when a token is created: it carries the clear token. */
export type CreatedApiToken = CreateApiTokenResponseDTO;
