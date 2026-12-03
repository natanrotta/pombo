import type {
  OfficialDeviceDTO,
  OfficialDeviceStatus,
} from "@pingo/shared-types";
import { BaseDevice, type BaseDeviceProps, type Device } from "./device.entity";
import type { InstagramDevice } from "./instagram-device.entity";

export interface OfficialDeviceProps extends BaseDeviceProps {
  /** The number (digits). */
  identifier: string;
  /** The row of its WhatsApp Business Account, which has the token. */
  officialAccountId: string;
  wabaId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  qualityRating: string | null;
  status: OfficialDeviceStatus;
  statusReason: string | null;
  statusChangedAt: Date;
  tokenExpiresAt: Date | null;
  firstWebhookAt: Date | null;
}

/** An official device: a number in Meta's Cloud API. The connector does not know
 *  that it exists. */
export class OfficialDevice extends BaseDevice<OfficialDeviceProps> {
  readonly type = "WHATSAPP_OFFICIAL";

  get status(): OfficialDeviceStatus {
    return this.props.status;
  }

  get officialAccountId(): string {
    return this.props.officialAccountId;
  }

  get phoneNumberId(): string {
    return this.props.phoneNumberId;
  }

  /** Never has the token. */
  public toJSON(): OfficialDeviceDTO {
    return {
      type: this.type,
      id: this.id,
      name: this.name,
      identifier: this.props.identifier,
      status: this.status,
      statusReason: this.props.statusReason,
      statusChangedAt: this.props.statusChangedAt.toISOString(),
      wabaId: this.props.wabaId,
      phoneNumberId: this.phoneNumberId,
      displayPhoneNumber: this.props.displayPhoneNumber,
      verifiedName: this.props.verifiedName,
      qualityRating: this.props.qualityRating,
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

export type AnyDevice = Device | OfficialDevice | InstagramDevice;
