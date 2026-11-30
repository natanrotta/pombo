import { useCallback, useState } from "react";
import { provesNotSent, useSendOfficialMessage } from "@/modules/official";
import {
  isSameSend,
  isUnknown,
  rowKey,
  type SandboxRow,
  type UnconfirmedSend,
} from "@/modules/messaging/presentation/utils/sandboxRows";

/** The rows of the sandbox's queue, and the official sends. */
export function useSandboxSends() {
  const { mutateAsync: sendOfficial } = useSendOfficialMessage();
  const [sends, setSends] = useState<SandboxRow[]>([]);

  /** In the place of the row with this key, or of the same send. Otherwise, at
   *  the end. */
  const putSend = useCallback(
    (key: string, row: SandboxRow) =>
      setSends((current) => {
        const isReplaced = (other: SandboxRow) =>
          rowKey(other) === key || isSameSend(other, row);
        return current.some(isReplaced)
          ? current.map((other) => (isReplaced(other) ? row : other))
          : [...current, row];
      }),
    [],
  );

  const clearSends = useCallback(
    () => setSends((current) => current.filter(isUnknown)),
    [],
  );

  /** Also one that nobody knows about: its key is lost. */
  const removeSend = useCallback(
    (key: string) =>
      setSends((current) => current.filter((row) => rowKey(row) !== key)),
    [],
  );

  /** Rejects when the message was refused, or when that is not known. */
  const deliverOfficial = useCallback(
    async (
      { request, place }: Pick<UnconfirmedSend, "request" | "place">,
      hadUnansweredTry: boolean,
    ) => {
      const key = request.idempotencyKey;
      try {
        const { messageId, status } = await sendOfficial(request);
        putSend(key, {
          messageId,
          status,
          deviceType: "WHATSAPP_OFFICIAL",
          place,
        });
      } catch (error) {
        const isRefused = provesNotSent(error, hadUnansweredTry);
        putSend(key, {
          request,
          place,
          phase: isRefused ? "refused" : "unknown",
        });
        throw error;
      }
    },
    [sendOfficial, putSend],
  );

  return { sends, putSend, clearSends, removeSend, deliverOfficial };
}
