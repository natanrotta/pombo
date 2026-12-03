import { useEffect, useRef } from "react";
import {
  Box,
  Button,
  Flex,
  Icon,
  IconButton,
  Stack,
  Text,
  useMediaQuery,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiChevronDown,
  FiRefreshCw,
  FiX,
} from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { WIDE_SHELL_QUERY } from "@/shared/constants/layout";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import type { HistorySync } from "@/modules/devices/domain/entities/Device";
import {
  isActiveHistorySync,
  useCancelHistorySync,
  useHistorySyncMinimized,
  useHistorySyncs,
} from "@/modules/devices/presentation/hooks/useHistorySyncs";

/** How long a finished or canceled import stays on screen. */
export const HISTORY_SYNC_HIDE_MS = 5_000;

const ratioOf = (sync: HistorySync) =>
  sync.status === "DONE" ? 1 : sync.total > 0 ? sync.done / sync.total : 0;

const percentOf = (sync: HistorySync) => Math.round(ratioOf(sync) * 100);

/**
 * The imports of WhatsApp Web history, at the corner of every screen: each
 * with its progress and Cancelar while it moves, its end once it is over. It
 * shrinks to a pill (kept across a reload); a finished one leaves by itself,
 * a failed one stays until it is closed.
 */
export function HistorySyncWidget() {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { syncs, dismiss } = useHistorySyncs();
  const [isMinimized, setMinimized] = useHistorySyncMinimized();
  const cancelSync = useCancelHistorySync();
  const cancelConfirm = useConfirm();
  const [isWide] = useMediaQuery([WIDE_SHELL_QUERY], { ssr: false });

  // A finished or canceled import leaves after a moment; one timer each.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    for (const sync of syncs) {
      const leaves = sync.status === "DONE" || sync.status === "CANCELED";
      if (!leaves || timers.current.has(sync.id)) continue;
      timers.current.set(
        sync.id,
        setTimeout(() => {
          timers.current.delete(sync.id);
          dismiss(sync.id);
        }, HISTORY_SYNC_HIDE_MS),
      );
    }
  }, [syncs, dismiss]);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  if (syncs.length === 0) return null;

  const active = syncs.filter(isActiveHistorySync);
  const shown = active.length > 0 ? active : syncs;
  const overall = Math.round(
    shown.reduce((sum, sync) => sum + percentOf(sync), 0) / shown.length,
  );

  const handleConfirmCancel = () =>
    cancelConfirm.confirm(async (id) => {
      try {
        await cancelSync.mutateAsync(id);
        showSuccess(t("historySync.canceled"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });

  return (
    <Box
      as="section"
      aria-label={t("historySync.region")}
      position="fixed"
      zIndex="sticky"
      right={isWide ? 6 : 3}
      // Over the bottom navigation of a narrow screen.
      bottom={isWide ? 6 : "calc(env(safe-area-inset-bottom) + 76px)"}
      data-cy="history-sync-widget"
    >
      {isMinimized ? (
        <Button
          size="sm"
          variant="outline"
          bg="bg.surface"
          borderRadius="full"
          boxShadow="shadow.toast"
          aria-label={t("historySync.restore")}
          onClick={() => setMinimized(false)}
          data-cy="history-sync-restore"
        >
          <FiRefreshCw />
          {t("historySync.pill", { percent: overall })}
        </Button>
      ) : (
        <Box
          w={{ base: "calc(100vw - 24px)", sm: "340px" }}
          bg="bg.surface"
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="xl"
          boxShadow="shadow.toast"
          overflow="hidden"
        >
          <Flex
            align="center"
            gap={2}
            px={4}
            py={2.5}
            borderBottomWidth="1px"
            borderColor="border.subtle"
          >
            <Icon boxSize="15px" color="status.info.fg">
              <FiRefreshCw />
            </Icon>
            <Text
              flex="1"
              fontSize="sm"
              fontWeight="600"
              color="text.primary"
              truncate
            >
              {t("historySync.title", { count: Math.max(active.length, 1) })}
            </Text>
            <IconButton
              aria-label={t("historySync.minimize")}
              variant="ghost"
              size="xs"
              onClick={() => setMinimized(true)}
              data-cy="history-sync-minimize"
            >
              <FiChevronDown />
            </IconButton>
          </Flex>
          <Stack gap={0} maxH="50vh" overflowY="auto">
            {syncs.map((sync) => (
              <SyncEntry
                key={sync.id}
                sync={sync}
                onCancel={() => cancelConfirm.requestConfirm(sync.id)}
                onClose={() => dismiss(sync.id)}
              />
            ))}
          </Stack>
        </Box>
      )}
      <ConfirmDialog
        isOpen={cancelConfirm.isOpen}
        onClose={cancelConfirm.cancel}
        onConfirm={handleConfirmCancel}
        title={t("historySync.cancelConfirm.title")}
        description={t("historySync.cancelConfirm.description")}
        confirmLabel={t("historySync.cancelConfirm.confirm")}
        cancelLabel={t("historySync.cancelConfirm.keep")}
        isLoading={cancelSync.isPending}
      />
    </Box>
  );
}

interface SyncEntryProps {
  sync: HistorySync;
  onCancel: () => void;
  onClose: () => void;
}

function SyncEntry({ sync, onCancel, onClose }: SyncEntryProps) {
  const { t } = useTranslation("devices");
  const isActive = isActiveHistorySync(sync);
  const percent = percentOf(sync);
  const isFailed = sync.status === "FAILED";

  return (
    <Box
      px={4}
      py={3}
      _notFirst={{ borderTopWidth: "1px", borderColor: "border.subtle" }}
      data-cy="history-sync-entry"
    >
      <Flex align="center" gap={2} mb={isActive ? 2 : 0}>
        {sync.status === "DONE" ? (
          <Icon boxSize="14px" color="status.success.fg">
            <FiCheckCircle />
          </Icon>
        ) : isFailed ? (
          <Icon boxSize="14px" color="status.error.fg">
            <FiAlertCircle />
          </Icon>
        ) : null}
        <Text
          flex="1"
          minW={0}
          fontSize="sm"
          color="text.primary"
          fontWeight="500"
          truncate
        >
          {sync.deviceName}
        </Text>
        <Text
          fontSize="xs"
          color={isFailed ? "status.error.fg" : "text.muted"}
          flexShrink={0}
        >
          {t(`historySync.status.${sync.status}`, { percent })}
        </Text>
        {isActive ? null : (
          <IconButton
            aria-label={t("historySync.close")}
            variant="ghost"
            size="2xs"
            onClick={onClose}
          >
            <FiX />
          </IconButton>
        )}
      </Flex>
      {isActive ? (
        <>
          <ProgressBar
            value={ratioOf(sync)}
            ariaLabel={t("historySync.progressLabel", {
              name: sync.deviceName,
            })}
          />
          <Flex align="center" justify="space-between" mt={2} gap={2}>
            <Text fontSize="xs" color="text.muted">
              {sync.trigger === "MANUAL" && sync.total > 0
                ? t("historySync.chats", {
                    done: sync.done,
                    total: sync.total,
                  })
                : null}
            </Text>
            <Button
              size="xs"
              variant="ghost"
              onClick={onCancel}
              data-cy="history-sync-cancel"
            >
              {t("historySync.cancel")}
            </Button>
          </Flex>
        </>
      ) : null}
      {isFailed ? (
        <Text fontSize="xs" color="text.muted" mt={1}>
          {t(`historySync.error.${sync.errorCode ?? "default"}`, {
            defaultValue: t("historySync.error.default"),
          })}
        </Text>
      ) : null}
    </Box>
  );
}
