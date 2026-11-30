import {
  MESSAGE_ERROR_REASONS,
  META_ERROR_CATALOG,
  type MessageErrorReason,
  type MetaErrorReason,
} from "@pingo/shared-types";
import type { MessageError } from "@/modules/official/domain/entities/OfficialMessage";

/** The `t` of the `official` namespace. */
type Translate = (key: string, options?: Record<string, unknown>) => string;

const KNOWN = new Set<string>(MESSAGE_ERROR_REASONS);

/** Their text only says that a send failed, and needs the code. */
const ONLY_SEND = new Set<string>(
  (Object.keys(META_ERROR_CATALOG) as MetaErrorReason[]).filter(
    (reason) => "isOurs" in META_ERROR_CATALOG[reason],
  ),
);

/** A reason newer than this page is an unknown error. */
const toKnown = (reason: string): MessageErrorReason =>
  KNOWN.has(reason) ? (reason as MessageErrorReason) : "unknown_error";

/** The texts that show Meta's code. */
const NEEDS_CODE = new Set<MessageErrorReason>([
  "not_applicable",
  "unknown_error",
]);

/** Why a message failed or, when somebody else sent it, arrived broken. */
export function messageErrorText(
  { reason, code }: Pick<MessageError, "reason" | "code">,
  t: Translate,
  isReceived = false,
): string {
  const known = toKnown(reason);
  if (isReceived && ONLY_SEND.has(known)) return t("errors.received");
  if (code === null && NEEDS_CODE.has(known)) return t("errors.generic");
  return t(`errors.${known}`, { code });
}

/** The same texts, for a device or an import. `null` when the reason says
 *  nothing about those: the caller has its own text. */
export function accountErrorText(
  reason: string | null,
  t: Translate,
): string | null {
  return reason && KNOWN.has(reason) && !ONLY_SEND.has(reason)
    ? t(`errors.${reason}`)
    : null;
}
