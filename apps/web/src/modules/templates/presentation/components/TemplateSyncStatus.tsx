import { memo } from "react";
import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/components/ui/Notice";
import { formatDateTime } from "@/shared/utils/date";
import { accountErrorText } from "@/modules/official";
import type { TemplateSync } from "@/modules/templates/domain/entities/Template";

interface TemplateSyncStatusProps {
  /** `null` when there was no import yet. */
  sync: TemplateSync | null;
}

/** How the newest import from Meta went, or is going. */
export const TemplateSyncStatus = memo(function TemplateSyncStatus({
  sync,
}: TemplateSyncStatusProps) {
  const { t } = useTranslation("templates");
  const { t: tOfficial } = useTranslation("official");
  if (!sync) return null;

  if (sync.status === "RUNNING") {
    return (
      <Notice tone="info">
        {t("sync.running", { count: sync.savedTemplates })}
      </Notice>
    );
  }
  if (sync.status === "FAILED") {
    return (
      <Notice tone="error" title={t("sync.failed")}>
        {accountErrorText(sync.errorReason, tOfficial) ??
          t("sync.failedDescription")}
      </Notice>
    );
  }
  return (
    <Text textStyle="caption" color="text.muted">
      {t("sync.done", {
        date: formatDateTime(sync.finishedAt ?? sync.startedAt),
      })}
    </Text>
  );
});
