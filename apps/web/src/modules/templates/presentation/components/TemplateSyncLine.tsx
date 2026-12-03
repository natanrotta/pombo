import { memo } from "react";
import { Button, chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiRefreshCw } from "@/shared/components/icons";
import { formatDateTime } from "@/shared/utils/date";
import type { TemplateSync } from "@/modules/templates/domain/entities/Template";

interface TemplateSyncLineProps {
  /** `null` when nothing was imported yet. */
  sync: TemplateSync | null;
  isSyncing: boolean;
  /** It still runs, for longer than it should, and is not followed any more. */
  isStalled?: boolean;
  onSync: () => void;
}

/** When the templates were last brought from Meta, and how to bring them now
 *  (`.tsync`). */
export const TemplateSyncLine = memo(function TemplateSyncLine({
  sync,
  isSyncing,
  isStalled = false,
  onSync,
}: TemplateSyncLineProps) {
  const { t } = useTranslation("templates");

  const text = isSyncing
    ? t("sync.running", { count: sync?.savedTemplates ?? 0 })
    : isStalled
      ? t("sync.stalled")
      : !sync
        ? t("sync.never")
        : sync.status === "FAILED"
          ? t("sync.failed")
          : t("sync.done", {
              date: formatDateTime(sync.finishedAt ?? sync.startedAt),
            });

  return (
    <chakra.span display="inline-flex" alignItems="center" gap="1.5">
      <chakra.span aria-live="polite" truncate>
        {text}
      </chakra.span>
      <Button
        variant="ghost"
        size="xs"
        onClick={onSync}
        loading={isSyncing}
        aria-label={t("sync.label")}
        flexShrink={0}
      >
        <Icon boxSize="3" aria-hidden>
          <FiRefreshCw />
        </Icon>
        {t("sync.action")}
      </Button>
    </chakra.span>
  );
});
