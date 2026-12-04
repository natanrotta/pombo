// ------------------------------------------------------------------
// Meta's error codes (WhatsApp Cloud API), each with one reason of ours. The
// API decides with it what to do, and the web which text to show. Only the code
// counts: Meta says that subcodes and titles go away.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes
// ------------------------------------------------------------------

/** What the person can do about it. */
export type MetaErrorAction =
  "choose_template" | "sync_templates" | "update_token" | "open_device";

interface MetaErrorRule {
  codes: readonly number[];
  /** Worth another try later. */
  retry?: true;
  /** Meta failed, and did not refuse it. Nothing says that it did not do what
   *  was asked, so a message is never sent again: its status settles it. */
  isDoubtful?: true;
  /** What it says about the number. */
  device?: "CREDENTIALS_INVALID" | "BLOCKED";
  action?: MetaErrorAction;
  /** It can only be a mistake of ours. */
  isOurs?: true;
}

export const META_ERROR_CATALOG = {
  window_closed: { codes: [131047], action: "choose_template" },
  recipient_unavailable: { codes: [131026] },
  recipient_blocked: { codes: [130403] },
  recipient_opted_out: { codes: [131050] },
  same_number: { codes: [131021] },
  // From March 2027, 131066 takes the place of 131049.
  marketing_not_delivered: { codes: [130472, 131049, 131066] },
  rate_limited: {
    codes: [4, 17, 341, 80007, 80008, 130429, 131056],
    retry: true,
  },
  maintenance: { codes: [131057, 2494100], retry: true },
  meta_unavailable: {
    codes: [1, 2, 131000, 131016, 133004],
    retry: true,
    isDoubtful: true,
  },
  sending_restricted: {
    codes: [130497, 131048, 131064],
    action: "open_device",
  },
  account_blocked: {
    codes: [368, 131031],
    device: "BLOCKED",
    action: "open_device",
  },
  auth_invalid: {
    codes: [0, 102, 190],
    device: "CREDENTIALS_INVALID",
    action: "update_token",
  },
  // And 200 to 299: see `metaErrorReason`.
  permission_missing: {
    codes: [3, 10, 131005],
    device: "CREDENTIALS_INVALID",
    action: "update_token",
  },
  payment_issue: {
    codes: [131042, 134011],
    device: "BLOCKED",
    action: "open_device",
  },
  phone_not_registered: {
    codes: [33, 131045, 133010],
    device: "BLOCKED",
    action: "open_device",
  },
  display_name_not_approved: { codes: [131037], action: "open_device" },
  template_params_invalid: {
    codes: [132000, 132012, 132018],
    action: "choose_template",
  },
  template_unavailable: {
    codes: [132001, 141002],
    action: "sync_templates",
  },
  template_paused: { codes: [132015], action: "choose_template" },
  template_disabled: { codes: [132016], action: "choose_template" },
  template_policy: { codes: [132007] },
  template_text_too_long: { codes: [132005] },
  marketing_templates_disabled: { codes: [131063] },
  media_upload_failed: { codes: [131053] },
  media_download_failed: { codes: [131052] },
  unsupported_type: { codes: [131051, 131060] },
  bsuid_not_supported: { codes: [131062] },
  invalid_request: { codes: [100, 131008, 131009, 135000], isOurs: true },
  // Instagram's codes need their subcode, so they are read by its own module,
  // never by `metaErrorReason`.
  /** Instagram: more than 24 h after the person's last message. */
  reply_window_closed: { codes: [] },
  /** Instagram: the owner turned off "Allow access to messages". */
  messages_access_disabled: {
    codes: [],
    device: "BLOCKED",
    action: "open_device",
  },
  /** Instagram: until App Review, only people with a role on the app. */
  app_review_required: { codes: [], action: "open_device" },
  /** Instagram: another app answers this conversation. */
  not_thread_owner: { codes: [] },
  /** Instagram: the comment was answered in private already, is older than 7
   *  days, or the live is over. */
  private_reply_unavailable: { codes: [] },
  /** From endpoints that Pingo does not call: templates (creation, insights),
   *  registration, migration, synchronization, Flows, usernames and the
   *  Marketing Messages API. */
  not_applicable: {
    codes: [
      2388012, 2388019, 2388039, 2388040, 2388047, 2388072, 2388073, 2388091,
      2388093, 2388103, 2388293, 2388299, 200005, 200006, 200007, 133000,
      133005, 133006, 133008, 133009, 133015, 133016, 136024, 2593079, 2593085,
      2593107, 2593108, 132068, 132069, 147006, 147007, 131055, 134100, 134101,
      134102, 1752041,
    ],
    isOurs: true,
  },
  /** A code that is not here yet, or no code at all. */
  unknown_error: { codes: [], isOurs: true },
} as const satisfies Record<string, MetaErrorRule>;

export type MetaErrorReason = keyof typeof META_ERROR_CATALOG;

export const META_ERROR_REASONS = Object.keys(
  META_ERROR_CATALOG,
) as MetaErrorReason[];

const REASON_BY_CODE = new Map<number, MetaErrorReason>(
  META_ERROR_REASONS.flatMap((reason) =>
    META_ERROR_CATALOG[reason].codes.map(
      (code) => [code, reason] as [number, MetaErrorReason],
    ),
  ),
);

/** Never fails: a code that Meta has just created is `unknown_error`. */
export function metaErrorReason(code: number | null): MetaErrorReason {
  if (code === null) return "unknown_error";
  const reason = REASON_BY_CODE.get(code);
  if (reason) return reason;
  return code >= 200 && code <= 299 ? "permission_missing" : "unknown_error";
}

export const metaErrorRule = (reason: MetaErrorReason): MetaErrorRule =>
  META_ERROR_CATALOG[reason];

/**
 * What the WhatsApp connector (QR code) says about a send that failed, when a
 * person can do something about it. Any other reason of its own is read as
 * `unknown_error`, with the connector's word in `details`.
 */
export const CONNECTOR_ERROR_REASONS = [
  "not_on_whatsapp",
  "rejected_by_whatsapp",
  /** WhatsApp restricted the first contacts of the number. */
  "reachout_timelock",
  "new_contact_limit",
  "media_unavailable",
  "media_too_large",
  "unsupported_media",
] as const;

export type ConnectorErrorReason = (typeof CONNECTOR_ERROR_REASONS)[number];

/**
 * Why a message failed, or arrived broken. Besides Meta's reasons and the
 * connector's:
 * - `expired`: it was not sent in time.
 * - `unreadable`: what was stored cannot be read.
 * - `interrupted`: the API stopped while Meta was being asked, so nobody
 *   knows whether it left. It is never sent again by itself.
 */
export const MESSAGE_ERROR_REASONS = [
  ...META_ERROR_REASONS,
  ...CONNECTOR_ERROR_REASONS,
  "expired",
  "unreadable",
  "interrupted",
] as const;

export type MessageErrorReason =
  MetaErrorReason | ConnectorErrorReason | "expired" | "unreadable" | "interrupted";

/** The error of a message. The text for a person comes from `reason`. */
export interface MessageErrorDTO {
  reason: MessageErrorReason;
  /** Meta's code; `null` when Meta did not refuse it. */
  code: number | null;
  /** Meta's own text, in English and cut, for who investigates. */
  details: string | null;
  action: MetaErrorAction | null;
}
