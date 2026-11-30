export const DEAD_LETTER_STATUSES = [
  "OPEN",
  "REDRIVE_REQUESTED",
  "REDRIVEN",
  "RESOLVED",
  "DISCARDED",
] as const;

export type DeadLetterStatus = (typeof DEAD_LETTER_STATUSES)[number];

export interface DeadLetterProps {
  id: string;
  queue: string;
  key: string;
  data: unknown;
  errorKind: string;
  errorMessage: string;
  attempts: number;
  status: DeadLetterStatus;
  redriveCount: number;
  firstFailedAt: Date;
  lastFailedAt: Date;
  redrivenAt: Date | null;
}

/** Work that ran out of attempts. */
export class DeadLetter {
  constructor(private readonly props: DeadLetterProps) {}

  get id(): string {
    return this.props.id;
  }

  get queue(): string {
    return this.props.queue;
  }

  get key(): string {
    return this.props.key;
  }

  get data(): unknown {
    return this.props.data;
  }

  get lastFailedAt(): Date {
    return this.props.lastFailedAt;
  }

  toJSON(): DeadLetterProps {
    return { ...this.props };
  }
}
