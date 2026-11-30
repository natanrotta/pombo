import { memo } from "react";
import { Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { TemplatePreview } from "@/modules/templates/presentation/components/TemplatePreview";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

type Tone = "success" | "info" | "warning" | "error" | "neutral";

/** Meta can create new ones, which are neutral. */
const STATUS_TONE: Partial<Record<string, Tone>> = {
  APPROVED: "success",
  PENDING: "info",
  IN_APPEAL: "info",
  PAUSED: "warning",
  LIMIT_EXCEEDED: "warning",
  PENDING_DELETION: "warning",
  REJECTED: "error",
  DISABLED: "error",
};

interface TemplateCardProps {
  template: MessageTemplate;
}

export const TemplateCard = memo(function TemplateCard({
  template,
}: TemplateCardProps) {
  const { t } = useTranslation("templates");
  const { name, language, category, status, quality, rejectedReason } =
    template;

  return (
    <SectionCard data-cy="template-card">
      <Stack gap={3}>
        <Flex align="flex-start" justify="space-between" gap={3}>
          <Stack gap={0.5} minW={0}>
            <Text textStyle="label" color="text.primary" wordBreak="break-all">
              {name}
            </Text>
            <Text textStyle="caption" color="text.muted">
              {[
                language,
                t(`category.${category}`, { defaultValue: category }),
                ...(quality && quality !== "UNKNOWN"
                  ? [
                      t("qualityValue", {
                        quality: t(`quality.${quality}`, {
                          defaultValue: quality,
                        }),
                      }),
                    ]
                  : []),
              ].join(" · ")}
            </Text>
          </Stack>
          <StatusBadge
            status={STATUS_TONE[status] ?? "neutral"}
            label={t(`status.${status}`, { defaultValue: status })}
            flexShrink={0}
          />
        </Flex>
        <TemplatePreview template={template} />
        {rejectedReason && rejectedReason !== "NONE" && (
          <Text textStyle="caption" color="status.error.fg">
            {t("rejectedReason", { reason: rejectedReason })}
          </Text>
        )}
        {status === "APPROVED" && !template.canSend && (
          <Text textStyle="caption" color="text.muted">
            {t("notSupported")}
          </Text>
        )}
      </Stack>
    </SectionCard>
  );
});
