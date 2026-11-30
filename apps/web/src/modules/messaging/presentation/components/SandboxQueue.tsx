import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FiActivity } from "@/shared/components/icons";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { SandboxQueueItem } from "@/modules/messaging/presentation/components/SandboxQueueItem";
import { SandboxUnconfirmedItem } from "@/modules/messaging/presentation/components/SandboxUnconfirmedItem";
import {
  isUnconfirmed,
  isUnknown,
  rowKey,
  type SandboxRow,
  type UnconfirmedSend,
} from "@/modules/messaging/presentation/utils/sandboxRows";

interface SandboxQueueProps {
  items: SandboxRow[];
  isSending: boolean;
  /** Finds out what happened to a send with no answer. */
  onCheck: (send: UnconfirmedSend) => void;
  /** Takes one of them away, by its key. */
  onDismiss: (key: string) => void;
  /** Empties the panel, but for the sends with no answer, without touching the
   *  composed message. */
  onClear: () => void;
}

/** The Sandbox's "response" panel: the live send queue of the last burst. Each
 *  row polls its own delivery status, so the list drains top-to-bottom (FIFO)
 *  and the humanized pacing (typing + jitter + long pauses) is observable in
 *  real time. Empty placeholder before the first send. */
export function SandboxQueue({
  items,
  isSending,
  onCheck,
  onDismiss,
  onClear,
}: SandboxQueueProps) {
  const { t } = useTranslation("sandbox");
  const { t: tChat } = useTranslation("conversations");
  const dismissal = useConfirm();
  const total = items.length;

  return (
    <Flex
      direction="column"
      minH="400px"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="2xl"
      boxShadow="shadow.card"
      overflow="hidden"
      data-cy="sandbox-queue"
    >
      <Flex
        align="center"
        justify="space-between"
        gap={3}
        px={4.5}
        py={4}
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        <Flex direction="column" gap={0.5} minW={0}>
          <Text textStyle="title" color="text.primary">
            {t("queue.title")}
          </Text>
          <Text textStyle="caption" color="text.secondary">
            {t("queue.subtitle")}
          </Text>
        </Flex>
        {!items.every(isUnknown) && (
          <Button variant="ghost" size="xs" color="text.brand" onClick={onClear}>
            {t("actions.clear")}
          </Button>
        )}
      </Flex>

      {total === 0 ? (
        <Flex flex="1" align="center" justify="center">
          <EmptyState
            icon={FiActivity}
            title={t("queue.empty.title")}
            description={t("queue.empty.description")}
            size="sm"
          />
        </Flex>
      ) : (
        <Box flex="1">
          {items.map((item, i) =>
            isUnconfirmed(item) ? (
              <SandboxUnconfirmedItem
                key={rowKey(item)}
                send={item}
                index={i + 1}
                total={total}
                isDisabled={isSending}
                onCheck={onCheck}
                onDismiss={dismissal.requestConfirm}
              />
            ) : (
              <SandboxQueueItem
                key={rowKey(item)}
                send={item}
                index={i + 1}
                total={total}
              />
            ),
          )}
        </Box>
      )}

      <ConfirmDialog
        isOpen={dismissal.isOpen}
        onClose={dismissal.cancel}
        onConfirm={() => dismissal.confirm(onDismiss)}
        title={t("queue.dismiss.title")}
        description={t("queue.dismiss.description")}
        confirmLabel={tChat("reply.discard")}
      />
    </Flex>
  );
}
