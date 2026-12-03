import { Logger } from "pino";
import type { ApiTokenScope } from "@pingo/shared-types";

declare global {
  namespace Express {
    interface Request {
      log: Logger;
      locale: string;
      /**
       * Session auth context, set by `authMiddleware()`. Carries the user and
       * the tenant (`accountId`) every owned-resource query scopes by (R1).
       */
      auth: {
        userId: string;
        accountId: string;
        language: string;
        /**
         * Capability scope when the request was authenticated with a
         * narrow-purpose token. Undefined for the standard full-access JWT.
         */
        scope?: string;
      };
      /**
       * Set by `emailVerificationAuthMiddleware()` on the send/verify-PIN
       * routes. Carries only the user id decoded from the `email:verify`
       * scoped token.
       */
      emailVerifyAuth?: {
        userId: string;
      };
      /**
       * API token context, set by `apiTokenAuthMiddleware()` on `/api/v1` and
       * `/api/mcp`: the account (every query scopes by it) and what the token
       * may do (`ApiAccess` in the `account` module). Present only there.
       */
      apiAuth?: {
        accountId: string;
        tokenId: string;
        scopes: ApiTokenScope[];
        deviceIds: string[];
        allowedRecipients: string[];
        recipientRule: "anyone" | "known";
        allowMediaUrls: boolean;
      };
    }
  }
}
