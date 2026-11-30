import type { ProblemKind } from "../value-object/problem";

export interface NewAlert {
  /** What can have only one problem at a time. */
  key: string;
  /** Null for a problem of the whole service. */
  deviceId: string | null;
  kind: ProblemKind;
  /** Replaces another kind that is open. One that can pass by itself does not:
   *  a ban followed by a drop is still about the ban. */
  urgent: boolean;
  notifyAt: Date;
}

/** An e-mail to send: about a problem or, with `resolvedAt`, about its end. */
export interface DueAlert {
  key: string;
  deviceId: string | null;
  kind: ProblemKind;
  openedAt: Date;
  resolvedAt: Date | null;
}

/** System-triggered: it spans every account, and no request reaches it. */
export interface IAlertsRepository {
  /** Opens the problem, or keeps the one that is open. */
  open(alert: NewAlert, now: Date): Promise<void>;
  /** The problem ended. It is told only if the problem was. */
  resolve(key: string, now: Date): Promise<void>;
  /** Forgets the problems, with nothing to tell. */
  discard(keys: string[]): Promise<void>;
  /** Takes what is due. What is not marked as told is due again at
   *  `leaseUntil`. Open ones of the kinds in `remind` are due again when they
   *  were last told before `toldBefore`. */
  claimDue(
    now: Date,
    leaseUntil: Date,
    remind: { kinds: ProblemKind[]; toldBefore: Date },
  ): Promise<DueAlert[]>;
  markTold(alert: DueAlert, now: Date): Promise<void>;
}
