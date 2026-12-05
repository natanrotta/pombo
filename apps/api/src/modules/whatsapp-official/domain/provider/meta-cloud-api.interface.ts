import type { Readable } from "node:stream";
import type { OfficialOutgoing } from "../value-object/official-outgoing";

/** What Meta knows about a token. */
export interface MetaToken {
  isValid: boolean;
  appId: string | null;
  /** The earliest of the token's end and of the end of its access to data.
   *  Null when it does not expire. */
  expiresAt: Date | null;
  scopes: string[];
  /** The accounts each scope is limited to. A scope that is not here reaches
   *  every account of its owner. */
  targets: Record<string, string[]>;
}

export interface MetaPhoneNumber {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  qualityRating: string | null;
}

export interface MetaHealth extends MetaPhoneNumber {
  canSend: "AVAILABLE" | "LIMITED" | "BLOCKED";
  /** Meta's code for what blocks or limits it. */
  errorCode: number | null;
}

/** The WhatsApp profile of the number: what the people it talks to see. The
 *  picture's URL expires. */
export interface MetaBusinessProfile {
  about: string | null;
  pictureUrl: string | null;
}

/** A phone (digits), or a BSUID when the phone is not known. */
export type MetaRecipient =
  { phone: string; bsuid?: never } | { bsuid: string; phone?: never };

export interface MetaSendResult {
  waMessageId: string;
  /** The phone as WhatsApp knows it, which can differ from the one that was
   *  typed. */
  phone: string | null;
  bsuid: string | null;
}

export interface MetaUpload {
  body: Readable;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}

export interface MetaDownload {
  body: Readable;
  mimeType: string;
}

/** A template as Meta describes it. */
export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  quality: string | null;
  rejectedReason: string | null;
  parameterFormat: string;
  components: unknown[];
}

export interface MetaTemplatesPage {
  templates: MetaTemplate[];
  nextCursor: string | null;
}

/**
 * Meta's Cloud API. Every method raises `MetaApiError` when Meta refuses, and
 * `MetaUnreachableError` when nobody knows what happened.
 */
export interface IMetaCloudApi {
  inspectToken(token: string): Promise<MetaToken>;
  /** The code of the login with Facebook for the token of its configuration:
   *  a system user's, which does not expire. Works once. */
  exchangeLogin(code: string): Promise<string>;
  /** A token that expires, still valid, for a new one: Meta then gives one
   *  that ends later, or the same. A system user's never expires. */
  extendToken(token: string): Promise<string>;
  /** The WhatsApp Business accounts given to a system user: its token names
   *  none (no `target_ids`), so they are asked of Meta. */
  listGrantedAccounts(token: string): Promise<string[]>;
  listPhoneNumbers(token: string, wabaId: string): Promise<MetaPhoneNumber[]>;
  /** From then on, Meta calls our webhook about this account. */
  subscribe(token: string, wabaId: string): Promise<void>;
  unsubscribe(token: string, wabaId: string): Promise<void>;
  getHealth(token: string, phoneNumberId: string): Promise<MetaHealth>;

  /** `reference` comes back in every status of the message. */
  send(
    token: string,
    phoneNumberId: string,
    to: MetaRecipient,
    message: OfficialOutgoing,
    reference: string,
  ): Promise<MetaSendResult>;
  /** The messages before it are marked too. */
  markRead(
    token: string,
    phoneNumberId: string,
    waMessageId: string,
  ): Promise<void>;

  /** Returns Meta's id of the file. */
  uploadMedia(
    token: string,
    phoneNumberId: string,
    file: MetaUpload,
  ): Promise<string>;
  downloadMedia(
    token: string,
    phoneNumberId: string,
    mediaId: string,
  ): Promise<MetaDownload>;

  getBusinessProfile(
    token: string,
    phoneNumberId: string,
  ): Promise<MetaBusinessProfile>;
  /** The profile picture, from one of Meta's own hosts, without the token. */
  downloadPicture(url: string): Promise<MetaDownload>;

  listTemplates(
    token: string,
    wabaId: string,
    cursor: string | null,
  ): Promise<MetaTemplatesPage>;
}
