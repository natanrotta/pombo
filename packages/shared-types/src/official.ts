// ------------------------------------------------------------------
// WhatsApp Official — Meta's Cloud API (`/api/official/*`). Nothing here is
// shared with the sends of the unofficial devices.
// ------------------------------------------------------------------

import type {
  SendButtons,
  SendLinkButton,
  SendList,
  SharedContact,
  SharedLocation,
} from "./channels.js";
import type { MessageErrorDTO } from "./meta-errors.js";
import type { MessageStatus } from "./messaging.js";

/** Mirrors the Prisma `official_device_status` enum. `PENDING_WEBHOOK` can
 *  already send, but Meta has not called Pingo yet. `CREDENTIALS_INVALID` needs
 *  a new token, and `BLOCKED` is solved at Meta. */
export const OFFICIAL_DEVICE_STATUSES = [
  "PENDING_WEBHOOK",
  "ACTIVE",
  "CREDENTIALS_INVALID",
  "BLOCKED",
] as const;

export type OfficialDeviceStatus = (typeof OFFICIAL_DEVICE_STATUSES)[number];

/** What Meta's window answers with, which depends on the configuration of the
 *  login: a system user's answers with a `code`, a person's with a `token`. */
export type MetaLoginGrant = "code" | "token";

/** What a login with Facebook gave: the code of a configuration of system-user
 *  token, or the short token of one of user token (which the API extends). */
export type MetaLoginProofDTO = { code: string } | { accessToken: string };

/** `PATCH /official/devices/:id/credentials` body: what a new login with
 *  Facebook gave. The devices of one WABA share the token. */
export type UpdateOfficialCredentialsRequestDTO = MetaLoginProofDTO;

/** What the Facebook SDK needs to open the login of Meta's app ("Facebook
 *  Login for Business") with one of its configurations. */
export interface MetaLoginDTO {
  appId: string;
  configId: string;
  /** `v27.0`. */
  graphVersion: string;
  /** What to ask Meta's window for. */
  grant: MetaLoginGrant;
}

/** `GET /official/setup`: what to paste in Meta's console. */
export interface OfficialSetupDTO {
  /** This Pingo has no Meta app, so nothing official works. */
  enabled: boolean;
  callbackUrl: string;
  verifyToken: string;
  /** The webhook fields to subscribe to. */
  fields: string[];
  /** Null when the login with Facebook is not configured. */
  login: MetaLoginDTO | null;
}

/** `POST /official/signup/numbers` body: what the login gave. */
export type ListSignupNumbersRequestDTO = MetaLoginProofDTO;

/** `POST /official/signup/numbers`: the numbers, and the login kept by the API
 *  for a few minutes under `signupId`, to connect the one picked. */
export interface SignupNumbersDTO {
  signupId: string;
  numbers: SignupNumberDTO[];
}

/** A number that the person's login reaches. */
export interface SignupNumberDTO {
  /** The WABA. */
  businessId: string;
  phoneId: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
}

/** `POST /official/signup` body: the number, with the login's code (the
 *  embedded signup said which number) or the `signupId` of the listing. */
export type OfficialSignupRequestDTO =
  | { name: string; code: string; businessId: string; phoneId: string }
  | { name: string; signupId: string; businessId: string; phoneId: string };

// Limits of Meta.
export const OFFICIAL_TEXT_MAX = 4096;
export const OFFICIAL_CAPTION_MAX = 1024;

const MB = 1024 * 1024;

/** What an official device can send, and how big. */
export const OFFICIAL_MEDIA = {
  image: {
    maxBytes: 5 * MB,
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
  },
  audio: {
    maxBytes: 16 * MB,
    mimeTypes: [
      "audio/aac",
      "audio/amr",
      "audio/mpeg",
      "audio/mp4",
      "audio/ogg",
    ],
  },
  document: {
    maxBytes: 100 * MB,
    mimeTypes: [
      "text/plain",
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
  },
} as const satisfies Record<
  string,
  { maxBytes: number; mimeTypes: readonly string[] }
>;

export type OfficialMediaType = keyof typeof OFFICIAL_MEDIA;

/** A video an official device sends (Meta: H.264 and AAC). A GIF is sent as
 *  one. */
export const OFFICIAL_VIDEO = {
  maxBytes: 16 * MB,
  mimeTypes: ["video/mp4", "video/3gpp"],
} as const satisfies { maxBytes: number; mimeTypes: readonly string[] };

/** `POST /official/devices/:id/media` 201. Meta keeps the file for 30 days. */
export interface OfficialMediaUploadDTO {
  mediaId: string;
  type: OfficialMediaType;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}

/** A file that was uploaded before. The token API also accepts a public URL,
 *  which Meta fetches. */
export type OfficialMediaSource =
  { mediaId: string; url?: never } | { url: string; mediaId?: never };

/** A card of a send. Without `phones`, it has none. */
export interface OfficialContactCard extends Omit<SharedContact, "phones"> {
  phones?: string[];
}

export interface OfficialButtons extends SendButtons {
  type: "buttons";
}

export interface OfficialList extends SendList {
  type: "list";
}

export interface OfficialLinkButton extends SendLinkButton {
  type: "cta_url";
}

export type OfficialMessageContent =
  | { type: "text"; text: string }
  | { type: "image"; media: OfficialMediaSource; caption?: string }
  | { type: "audio"; media: OfficialMediaSource }
  | { type: "video"; media: OfficialMediaSource; caption?: string }
  /** A WebP of up to 500 KB (100 KB when it does not move). */
  | { type: "sticker"; media: OfficialMediaSource }
  | { type: "location"; location: SharedLocation }
  | { type: "contacts"; contacts: OfficialContactCard[] }
  | OfficialButtons
  | OfficialList
  | OfficialLinkButton
  /** To a message the person sent in the last 30 days; `""` takes it back. */
  | { type: "reaction"; messageId: string; emoji: string }
  | {
      type: "document";
      media: OfficialMediaSource;
      fileName: string;
      caption?: string;
    }
  | {
      type: "template";
      templateId: string;
      /** By `TemplateVariable.key`. */
      variables: Record<string, string>;
      /** For a template with a file in its header. */
      headerMedia?: OfficialMediaSource;
    };

export type OfficialMessageType = OfficialMessageContent["type"];

/** A chat of the inbox, or a phone (only its digits count). */
export type OfficialRecipient =
  { chatId: string; phone?: never } | { phone: string; chatId?: never };

/** `POST /official/devices/:id/messages` body, with an `Idempotency-Key`
 *  header (the inbox's template send; `/api/v1` reaches the same use case).
 *  Outside of the 24 h window, only a template can be sent. */
export interface SendOfficialMessageRequestDTO {
  to: OfficialRecipient;
  message: OfficialMessageContent;
  /** A message of the same chat, which this one answers. */
  replyToMessageId?: string;
}

/** 202: accepted, NOT delivered. The message is already in the chat, with this
 *  id, and its state changes there. */
export interface SendOfficialMessageResponseDTO {
  messageId: string;
  chatId: string;
  status: MessageStatus;
}

/** Where a send of the official channel is (`GET …/messages/:messageId`). */
export interface OfficialMessageStatusDTO {
  messageId: string;
  chatId: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
  createdAt: string;
  updatedAt: string;
}

/** What a send has to fill in. */
export interface TemplateVariable {
  /** `header.1`, `body.first_name`, `button.0`. */
  key: string;
  component: "header" | "body" | "button";
  /** The number or the name in the braces; of a button, its text. */
  label: string;
  /** Given when the template was created. */
  example: string | null;
}

export type TemplateHeaderMedia = "image" | "document";

/** A template to show and to fill in. */
export interface MessageTemplateDTO {
  id: string;
  name: string;
  language: string;
  /** Meta's own values (`MARKETING`, `UTILITY`, …). New ones can appear. */
  category: string;
  /** Only `APPROVED` can be sent. New values can appear. */
  status: string;
  quality: string | null;
  rejectedReason: string | null;
  /** Approved, and made only of what Pingo knows how to send. */
  canSend: boolean;
  /** With the variables as they are: `Hi {{1}}`. */
  header: string | null;
  headerMedia: TemplateHeaderMedia | null;
  body: string;
  footer: string | null;
  buttons: string[];
  variables: TemplateVariable[];
  updatedAt: string;
}

/** How the last import of the templates of a WABA ended. An import runs in
 *  the request that asks for it (or in the background, after a webhook of
 *  Meta), so a running one is never read back. */
export const TEMPLATE_SYNC_STATUSES = ["DONE", "FAILED"] as const;

export type TemplateSyncStatus = (typeof TEMPLATE_SYNC_STATUSES)[number];

export interface TemplateSyncDTO {
  status: TemplateSyncStatus;
  savedTemplates: number;
  /** A `MetaErrorReason`, when it failed. */
  errorReason: string | null;
  startedAt: string;
  finishedAt: string | null;
}

/** `GET /official/devices/:id/templates`. The devices of one WABA have the same
 *  ones. */
export interface MessageTemplatesDTO {
  templates: MessageTemplateDTO[];
  /** The newest import; `null` when there was none. */
  sync: TemplateSyncDTO | null;
}

/** At most this many in `AccountTemplatesDTO.templates`. */
export const ACCOUNT_TEMPLATES_LIMIT = 2000;

/** How many days back `AccountTemplateDTO.recentSends` counts. */
export const TEMPLATE_SENDS_DAYS = 30;

/** A template in the list of the whole account. */
export interface AccountTemplateDTO extends MessageTemplateDTO {
  /** Meta's id and the WABA's, for the link to Meta's manager. */
  metaTemplateId: string;
  wabaId: string;
  /** The official devices that send it: those of its WABA. */
  deviceIds: string[];
  /** Sends in the last `TEMPLATE_SENDS_DAYS` days, failed ones left out: of
   *  the device of the filter, or of every device. */
  recentSends: number;
}

/** `GET /official/templates?deviceId=`: the templates of every official device of the
 *  account, or of the WABA of one. */
export interface AccountTemplatesDTO {
  /** By name, the first `ACCOUNT_TEMPLATES_LIMIT`. */
  templates: AccountTemplateDTO[];
  /** There are more than `templates`: a device filter shows the rest. */
  truncated: boolean;
  /** The newest import of each WABA in view, as one: failed when any failed,
   *  and otherwise as old as the oldest. `null` when a WABA in view was never
   *  imported. */
  sync: TemplateSyncDTO | null;
}

/** `POST /official/templates/sync`: the WABA of one device, or every one.
 *  200 with the finished import as one, as in `AccountTemplatesDTO.sync`. */
export interface SyncAccountTemplatesRequestDTO {
  deviceId?: string;
}
