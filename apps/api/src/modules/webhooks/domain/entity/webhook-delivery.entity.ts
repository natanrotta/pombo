import type { DeviceWebhooks, WebhookDeliveryDTO } from "@pingo/shared-types";
import type { WebhookEvent } from "./webhook-event";

export interface WebhookDeliveryProps {
  id: string;
  deviceId: string;
  hook: keyof DeviceWebhooks;
  eventType: string;
  /** null when it cannot be opened any more (the key was changed). */
  event: WebhookEvent | null;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: Date;
}

/** One event owed to one URL of the customer. */
export class WebhookDelivery {
  constructor(private readonly props: WebhookDeliveryProps) {}

  get id(): string {
    return this.props.id;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  get hook(): keyof DeviceWebhooks {
    return this.props.hook;
  }

  get event(): WebhookEvent | null {
    return this.props.event;
  }

  /** Attempts already made, the one in progress included. */
  get attempts(): number {
    return this.props.attempts;
  }

  public toJSON(): WebhookDeliveryDTO {
    return {
      id: this.id,
      eventType: this.props.eventType,
      hook: this.hook,
      attempts: this.attempts,
      lastStatusCode: this.props.lastStatusCode,
      lastError: this.props.lastError,
      createdAt: this.props.createdAt.toISOString(),
    };
  }
}
