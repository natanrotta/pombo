/**
 * Who a token may send to. Declared once in `@pingo/shared-types` and mirrored
 * by the Prisma `api_token_recipient_rule` enum (`recipient-rule.spec.ts`).
 * `known` is someone who already wrote to the device, or a group it is in: the
 * same line as the first-contact limit.
 */
export type { ApiTokenRecipientRule } from "@pingo/shared-types";
export { API_TOKEN_RECIPIENT_RULES } from "@pingo/shared-types";
