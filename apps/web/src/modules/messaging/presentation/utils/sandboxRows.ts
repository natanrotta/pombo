import type { SendOfficialArgs } from "@/modules/official";
import type { SandboxSend } from "@/modules/messaging/domain/entities/Message";

/** Where an official message is in its burst. */
export interface BurstPlace {
  /** Only the same device, recipient, content and count have the same one. */
  burst: string;
  /** From 1. */
  index: number;
}

/** A send that was accepted. An unofficial one has no place: its bursts always
 *  start again. */
export type AcceptedSend = SandboxSend & { place?: BurstPlace };

/** An official send that was not accepted, as far as we know. */
export interface UnconfirmedSend {
  /** All of it: only the same content, with the same key, can never be sent
   *  twice. */
  request: SendOfficialArgs;
  place: BurstPlace;
  /** `unknown`: there was no answer, so it may have been sent. `refused`: an
   *  answer proved that it was not. */
  phase: "unknown" | "refused";
}

/** A row of the sandbox's queue. */
export type SandboxRow = AcceptedSend | UnconfirmedSend;

export const isUnconfirmed = (row: SandboxRow): row is UnconfirmedSend =>
  "request" in row;

/** Only the person may take these away, one by one: their key would be lost. */
export const isUnknown = (row: SandboxRow): row is UnconfirmedSend =>
  isUnconfirmed(row) && row.phase === "unknown";

export const rowKey = (row: SandboxRow): string =>
  isUnconfirmed(row) ? row.request.idempotencyKey : row.messageId;

/** A refused send that is sent again has a new key, and the same place. */
export const isSameSend = (a: SandboxRow, b: SandboxRow): boolean =>
  a.place !== undefined &&
  a.place.burst === b.place?.burst &&
  a.place.index === b.place.index;
