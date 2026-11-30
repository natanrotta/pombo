import { useTranslation } from "react-i18next";
import {
  isMessageGone,
  messageErrorText,
  useOfficialMessageStatus,
} from "@/modules/official";
import { useMessageStatus } from "@/modules/messaging/presentation/hooks/useSendMessage";
import type { SandboxSend } from "@/modules/messaging/domain/entities/Message";

/** Follows a send of the sandbox, through the route of its type of device. */
export function useSandboxSendStatus({
  messageId,
  status,
  deviceType,
}: SandboxSend) {
  const { t } = useTranslation("sandbox");
  const { t: tOfficial } = useTranslation("official");
  const isOfficial = deviceType === "WHATSAPP_OFFICIAL";
  const official = useOfficialMessageStatus(messageId, isOfficial);
  const unofficial = useMessageStatus(messageId, !isOfficial);

  const error = official.data?.error;
  const reason = unofficial.data?.failureReason;
  const query = isOfficial ? official : unofficial;
  return {
    status: query.data?.status ?? status,
    /** Why it failed, in the language of the person. */
    failure: error
      ? messageErrorText(error, tOfficial)
      : reason
        ? t(`failure.${reason}`, { defaultValue: reason })
        : null,
    /** Nothing else will be checked: another error of an official message is
     *  tried again. */
    isError: isOfficial ? isMessageGone(official.error) : unofficial.isError,
    /** When it was last checked. */
    updatedAt: query.dataUpdatedAt,
  };
}
