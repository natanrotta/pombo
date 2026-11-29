import type { ChatDTO } from "@pingo/shared-types";

export interface ChatProps {
  deviceId: string;
  jid: string;
  phone: string | null;
  name: string | null;
  isGroup: boolean;
  lastMessageAt: Date | null;
  lastInboundAt: Date | null;
}

/** A conversation, as the connector recorded it. */
export class Chat {
  constructor(private readonly props: ChatProps) {}

  get deviceId(): string {
    return this.props.deviceId;
  }

  get jid(): string {
    return this.props.jid;
  }

  get phone(): string | null {
    return this.props.phone;
  }

  get name(): string | null {
    return this.props.name;
  }

  /** The other side has already written, so a message to it is an answer and
   *  not a first contact. */
  get hasWritten(): boolean {
    return this.props.isGroup || this.props.lastInboundAt !== null;
  }

  public toJSON(): ChatDTO {
    return {
      jid: this.jid,
      phone: this.phone,
      name: this.name,
      isGroup: this.props.isGroup,
      lastMessageAt: this.props.lastMessageAt?.toISOString() ?? null,
      lastInboundAt: this.props.lastInboundAt?.toISOString() ?? null,
    };
  }
}
