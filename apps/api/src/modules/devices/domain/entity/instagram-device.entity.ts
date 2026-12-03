import type {
  InstagramApi,
  InstagramDeviceDTO,
  OfficialDeviceStatus,
} from "@pingo/shared-types";
import { BaseDevice, type BaseDeviceProps } from "./device.entity";

export interface InstagramDeviceProps extends BaseDeviceProps {
  instagramId: string;
  username: string;
  api: InstagramApi;
  status: OfficialDeviceStatus;
  statusReason: string | null;
  statusChangedAt: Date;
  tokenExpiresAt: Date | null;
  firstWebhookAt: Date | null;
}

/** A professional account of Instagram. The connector does not know that it
 *  exists. */
export class InstagramDevice extends BaseDevice<InstagramDeviceProps> {
  readonly type = "INSTAGRAM";

  get status(): OfficialDeviceStatus {
    return this.props.status;
  }

  get instagramId(): string {
    return this.props.instagramId;
  }

  get username(): string {
    return this.props.username;
  }

  /** Never has the token. */
  public toJSON(): InstagramDeviceDTO {
    return {
      type: this.type,
      id: this.id,
      name: this.name,
      identifier: `@${this.username}`,
      instagramId: this.instagramId,
      username: this.username,
      api: this.props.api,
      status: this.status,
      statusReason: this.props.statusReason,
      statusChangedAt: this.props.statusChangedAt.toISOString(),
      tokenExpiresAt: this.props.tokenExpiresAt?.toISOString() ?? null,
      firstWebhookAt: this.props.firstWebhookAt?.toISOString() ?? null,
      webhooks: this.webhooks,
      hasReceiveSecret: this.sealedReceiveSecret !== null,
      hasWaitingSecret: this.sealedWaitingSecret !== null,
      waiting: this.waiting,
      avatarUrl: this.avatarUrl,
      profile: this.profileJSON(),
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
