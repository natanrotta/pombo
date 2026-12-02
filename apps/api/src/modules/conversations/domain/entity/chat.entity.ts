import type { ChatDTO, DeviceType } from "@pingo/shared-types";

export interface ChatProps {
  id: string;
  type: DeviceType;
  deviceId: string;
  /** null in an official one. */
  jid: string | null;
  phone: string | null;
  name: string | null;
  /** Instagram only. */
  username: string | null;
  /** Instagram only: who the person is for this account. Never on the wire. */
  igsid?: string | null;
  isGroup: boolean;
  lastMessageAt: Date | null;
  lastInboundAt: Date | null;
  unreadCount: number;
  /** null in an unofficial one, and when the person never wrote. */
  windowClosesAt: Date | null;
}

/** A conversation of either type. It is also all we know about the person. */
export class Chat {
  constructor(private readonly props: ChatProps) {}

  get id(): string {
    return this.props.id;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  get jid(): string | null {
    return this.props.jid;
  }

  get phone(): string | null {
    return this.props.phone;
  }

  get name(): string | null {
    return this.props.name;
  }

  get igsid(): string | null {
    return this.props.igsid ?? null;
  }

  /** The other side has already written, so a message to it is an answer and
   *  not a first contact. */
  get hasWritten(): boolean {
    return this.props.isGroup || this.props.lastInboundAt !== null;
  }

  get windowClosesAt(): Date | null {
    return this.props.windowClosesAt;
  }

  get lastMessageAt(): Date | null {
    return this.props.lastMessageAt;
  }

  public toJSON(): ChatDTO {
    return {
      id: this.id,
      type: this.props.type,
      jid: this.jid,
      phone: this.phone,
      name: this.name,
      username: this.props.username,
      isGroup: this.props.isGroup,
      lastMessageAt: this.props.lastMessageAt?.toISOString() ?? null,
      lastInboundAt: this.props.lastInboundAt?.toISOString() ?? null,
      unreadCount: this.props.unreadCount,
      windowClosesAt: this.windowClosesAt?.toISOString() ?? null,
    };
  }
}
