import type { ApiTokenDTO, ApiTokenScope } from "@pingo/shared-types";
import type { ApiTokenRecipientRule } from "../value-object/recipient-rule";

export interface ApiTokenProps {
  id: string;
  accountId: string;
  name: string;
  scopes: ApiTokenScope[];
  /** Empty = every device. */
  deviceIds: string[];
  /** Empty = anyone. */
  allowedRecipients: string[];
  recipientRule: ApiTokenRecipientRule;
  /** An MCP send may carry a file from a URL. */
  allowMediaUrls: boolean;
  /** Display-safe fragment (`pgo_…` + last chars) — never the secret. */
  tokenPrefix: string;
  lastUsedAt: Date | null;
  createdAt: Date;
}

/** A credential of `/api/v1` and `/api/mcp`. Neither the token nor its hash is
 *  ever loaded back (R22). */
export class ApiToken {
  constructor(private readonly props: ApiTokenProps) {}

  get id(): string {
    return this.props.id;
  }

  /** What a request made with this token may do. */
  get access(): ApiAccess {
    return {
      tokenId: this.id,
      accountId: this.props.accountId,
      scopes: this.props.scopes,
      deviceIds: this.props.deviceIds,
      allowedRecipients: this.props.allowedRecipients,
      recipientRule: this.props.recipientRule,
      allowMediaUrls: this.props.allowMediaUrls,
    };
  }

  public toJSON(): ApiTokenDTO {
    return {
      id: this.id,
      name: this.props.name,
      scopes: this.props.scopes,
      deviceIds: this.props.deviceIds,
      allowedRecipients: this.props.allowedRecipients,
      recipientRule: this.props.recipientRule,
      allowMediaUrls: this.props.allowMediaUrls,
      prefix: this.props.tokenPrefix,
      createdAt: this.props.createdAt.toISOString(),
      lastUsedAt: this.props.lastUsedAt?.toISOString() ?? null,
    };
  }
}

/** The authenticated context of a token request. */
export interface ApiAccess {
  tokenId: string;
  accountId: string;
  scopes: ApiTokenScope[];
  deviceIds: string[];
  allowedRecipients: string[];
  recipientRule: ApiTokenRecipientRule;
  allowMediaUrls: boolean;
}

export const canUseDevice = (access: ApiAccess, deviceId: string): boolean =>
  access.deviceIds.length === 0 || access.deviceIds.includes(deviceId);
