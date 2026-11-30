import { memo, useState } from "react";
import { Spinner, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { MessageStatusBadge } from "@/modules/messaging/presentation/components/MessageStatusBadge";
import { SandboxQueueRow } from "@/modules/messaging/presentation/components/SandboxQueueRow";
import { useSandboxSendStatus } from "@/modules/messaging/presentation/hooks/useSandboxSendStatus";
import type { SandboxSend } from "@/modules/messaging/domain/entities/Message";

/** How long a row may sit PENDING before we explain the pacer's queue. */
const LONG_PENDING_MS = 15_000;

/** Nothing comes after these. */
const SETTLED = new Set<SandboxSend["status"]>(["READ", "PLAYED", "FAILED"]);

interface SandboxQueueItemProps {
  /** The answer of the send, whose status shows until the first poll lands. */
  send: SandboxSend;
  index: number;
  total: number;
}

/** A single row of the Sandbox send queue. Owns its OWN live-status poll (stops
 *  at READ/FAILED), so every queued message tracks its drain independently —
 *  which is exactly how the humanized pacing becomes visible: earlier rows climb
 *  to SERVER_ACK/READ while later ones sit PENDING, spaced out by the drain's
 *  typing window and long pauses. */
export const SandboxQueueItem = memo(function SandboxQueueItem({
  send,
  index,
  total,
}: SandboxQueueItemProps) {
  const { t } = useTranslation("sandbox");

  const { status, failure, isError, updatedAt } = useSandboxSendStatus(send);
  const isPolling = !SETTLED.has(status) && !isError;

  // Client clock only: when the row first rendered vs. its latest poll. The
  // 2s poll re-renders the row, so no timer of its own is needed.
  const [shownAt] = useState(() => Date.now());
  const waitedMs = updatedAt - shownAt;
  const showPacingHint =
    // Only the unofficial sends are paced.
    send.deviceType === "WHATSAPP" &&
    status === "PENDING" &&
    !isError &&
    waitedMs > LONG_PENDING_MS;

  return (
    <SandboxQueueRow
      index={index}
      total={total}
      title={send.messageId}
      status={
        <>
          {isPolling && <Spinner size="xs" color="text.muted" />}
          <MessageStatusBadge status={status} isPending={isPolling} />
        </>
      }
    >
      {/* Only what the badge does NOT already say. */}
      {(failure || showPacingHint) && (
        <Text
          textStyle="caption"
          color={failure ? "status.error.fg" : "text.muted"}
          lineClamp={2}
        >
          {failure ?? t("queue.pacingPending")}
        </Text>
      )}
    </SandboxQueueRow>
  );
});
