import type {
  DeviceProfileDTO,
  DeviceWebhooks,
  WaitingSettings,
  WhatsAppDeviceDTO,
} from "@pingo/shared-types";
import {
  type DeviceProfileState,
  NO_PROFILE,
} from "../value-object/device-profile";
import { type DeviceStatus } from "../value-object/device-status";

/** Per-event webhook delivery URLs — declared in the shared wire contract. */
export type { DeviceWebhooks };

/** What both types of device have. */
export interface BaseDeviceProps {
  id: string;
  /** The tenant that owns this device (BASELINE R1). */
  accountId: string;
  name: string;
  /** Generated at registration, returned exactly once; never re-exposed. */
  webhookSecret: string | null;
  webhooks: DeviceWebhooks;
  /** Created by the receiver of `onReceive`, and sealed; never exposed. */
  sealedReceiveSecret: string | null;
  /** The same, for `onWaiting`. */
  sealedWaitingSecret: string | null;
  waiting: WaitingSettings;
  /** When `onWaiting` was turned on; null while it is off. */
  waitingSince: Date | null;
  /** Its own profile at the provider. Absent: never read. */
  profile?: DeviceProfileState;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeviceProps extends BaseDeviceProps {
  /** null until pairing — WhatsApp is the source of truth for it. */
  identifier: string | null;
  status: DeviceStatus;
  statusReason: string | null;
  statusCode: number | null;
  statusChangedAt: Date | null;
  resumeAt: Date | null;
  phoneLastSeenAt: Date | null;
  outreachPausedUntil: Date | null;
  lastConnectedAt: Date | null;
  /** Chosen at creation: the pairing imports the last 90 days of messages. */
  syncHistory: boolean;
}

/** What the receiver's secret is sealed for: it opens nowhere else, not even in
 *  place of one of the device's messages. */
export const receiveSecretContext = (deviceId: string): string =>
  `${deviceId}:receive-secret`;

export const waitingSecretContext = (deviceId: string): string =>
  `${deviceId}:waiting-secret`;

export abstract class BaseDevice<P extends BaseDeviceProps> {
  constructor(protected readonly props: P) {}

  get id(): string {
    return this.props.id;
  }

  get accountId(): string {
    return this.props.accountId;
  }

  get name(): string {
    return this.props.name;
  }

  get webhookSecret(): string | null {
    return this.props.webhookSecret;
  }

  get webhooks(): DeviceWebhooks {
    return this.props.webhooks;
  }

  get sealedReceiveSecret(): string | null {
    return this.props.sealedReceiveSecret;
  }

  get sealedWaitingSecret(): string | null {
    return this.props.sealedWaitingSecret;
  }

  get waiting(): WaitingSettings {
    return this.props.waiting;
  }

  get waitingSince(): Date | null {
    return this.props.waitingSince;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get profile(): DeviceProfileState {
    return this.props.profile ?? NO_PROFILE;
  }

  /** The path of its own photo, which changes with the photo (its key ends in
   *  a new id), so a browser never shows an old one from its cache. */
  get avatarUrl(): string | null {
    const key = this.profile.avatarKey;
    if (!key) return null;
    const version = key.split("/").at(-1) ?? "";
    return `/devices/${this.id}/avatar?v=${encodeURIComponent(version)}`;
  }

  protected profileJSON(): DeviceProfileDTO {
    const { name, about, requestedAt, checkedAt } = this.profile;
    return {
      name,
      about,
      refreshing: requestedAt !== null,
      checkedAt: checkedAt?.toISOString() ?? null,
    };
  }
}

/** An unofficial device: a session of the connector. */
export class Device extends BaseDevice<DeviceProps> {
  readonly type = "WHATSAPP";

  get identifier(): string | null {
    return this.props.identifier;
  }

  get status(): DeviceStatus {
    return this.props.status;
  }

  /** The only status that can send. */
  get isConnected(): boolean {
    return this.props.status === "CONNECTED";
  }

  /** WhatsApp restricted messages to people who never wrote to this number. */
  isOutreachPaused(now: Date): boolean {
    const until = this.props.outreachPausedUntil;
    return until !== null && until > now;
  }

  get lastConnectedAt(): Date | null {
    return this.props.lastConnectedAt;
  }

  /**
   * Public wire projection returned by GET endpoints. NEVER leaks
   * `webhookSecret` (shown exactly once, at registration) or a receiver's
   * secret. The per-event webhook URLs ARE exposed so the settings screen can populate the form.
   */
  public toJSON(): WhatsAppDeviceDTO {
    const iso = (date: Date | null): string | null =>
      date ? date.toISOString() : null;
    return {
      type: this.type,
      id: this.id,
      name: this.name,
      identifier: this.identifier,
      status: this.status,
      statusReason: this.props.statusReason,
      statusCode: this.props.statusCode,
      statusChangedAt: iso(this.props.statusChangedAt),
      resumeAt: iso(this.props.resumeAt),
      phoneLastSeenAt: iso(this.props.phoneLastSeenAt),
      outreachPausedUntil: iso(this.props.outreachPausedUntil),
      webhooks: this.webhooks,
      hasReceiveSecret: this.sealedReceiveSecret !== null,
      hasWaitingSecret: this.sealedWaitingSecret !== null,
      waiting: this.waiting,
      lastConnectedAt: iso(this.lastConnectedAt),
      syncHistory: this.props.syncHistory,
      avatarUrl: this.avatarUrl,
      profile: this.profileJSON(),
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
