import { memo, useCallback, useState, type ReactNode } from "react";
import { Box, Flex, Grid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FormField } from "@/shared/components/forms/FormField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { formatDateTime } from "@/shared/utils/date";
import type { AccountTemplate } from "@/modules/templates/domain/entities/Template";
import { TemplateChatPreview } from "@/modules/templates/presentation/components/TemplateChatPreview";
import {
  metaTemplateUrl,
  statusToneOf,
} from "@/modules/templates/presentation/utils/accountTemplates";
import {
  sandboxTemplatePath,
  type SandboxTemplateState,
} from "@/modules/templates/presentation/utils/sandboxTemplate";

interface TemplateDetailModalProps {
  /** Kept by the page after the modal closes, while it leaves. */
  template: AccountTemplate;
  isOpen: boolean;
  onClose: () => void;
  /** The official device it is tested on: the one of the filter, or the
   *  first of its WABA. Null when none can. */
  deviceId: string | null;
  /** The names of the devices of its WABA. */
  deviceNames: string[];
}

const EMPTY_VALUE = "—";

/**
 * One template (`.mcard`): its details, why Meta refused it, and its variables
 * on the left; on the right, the phone's preview, which follows what is typed.
 * An approved one is tested in the Sandbox of a device, with what was typed; any
 * other is fixed at Meta, which is where templates are edited.
 */
export const TemplateDetailModal = memo(function TemplateDetailModal({
  template,
  isOpen,
  onClose,
  deviceId,
  deviceNames,
}: TemplateDetailModalProps) {
  const { t, i18n } = useTranslation("templates");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const [values, setValues] = useState<Record<string, string>>({});

  const canTest = template.canSend && deviceId !== null;
  const isApproved = template.status === "APPROVED";

  const handleTest = useCallback(() => {
    if (!deviceId) return;
    const state: SandboxTemplateState = { templateVariables: values };
    navigate(sandboxTemplatePath(deviceId, template.id), { state });
  }, [deviceId, navigate, template.id, values]);

  const handleEdit = useCallback(() => {
    window.open(metaTemplateUrl(template), "_blank", "noopener,noreferrer");
  }, [template]);

  const details: { key: string; value: ReactNode }[] = [
    {
      key: "status",
      value: (
        <StatusBadge
          status={statusToneOf(template.status)}
          label={t(`status.${template.status}`, {
            defaultValue: template.status,
          })}
        />
      ),
    },
    {
      key: "category",
      value: t(`category.${template.category}`, {
        defaultValue: template.category,
      }),
    },
    {
      key: "language",
      value: (
        <Text as="span" textStyle="mono" fontSize="sm">
          {template.language}
        </Text>
      ),
    },
    {
      key: "quality",
      value: template.quality
        ? t(`quality.${template.quality}`, { defaultValue: template.quality })
        : EMPTY_VALUE,
    },
    {
      key: "devices",
      value: deviceNames.length > 0 ? deviceNames.join(", ") : EMPTY_VALUE,
    },
    {
      key: "updatedAt",
      value: (
        <Text as="span" textStyle="numeric" fontSize="sm">
          {formatDateTime(template.updatedAt)}
        </Text>
      ),
    },
  ];

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={template.name}
      size="xl"
      scrollBehavior="inside"
      cancelActionLabel={tc("actions.close")}
      primaryActionLabel={
        isApproved
          ? canTest
            ? t("detail.test")
            : undefined
          : t("detail.editAtMeta")
      }
      onPrimaryAction={isApproved ? handleTest : handleEdit}
    >
      <Grid
        templateColumns={{ base: "1fr", md: "320px minmax(0, 1fr)" }}
        gap="5"
        alignItems="stretch"
      >
        <Stack gap="5" minW={0}>
          <Flex align="center" gap="2">
            <Text
              textStyle="mono"
              fontSize="sm"
              fontWeight="500"
              flex="1"
              wordBreak="break-all"
            >
              {template.name}
            </Text>
            <CopyButton value={template.name} ariaLabel={t("detail.copy")} />
          </Flex>

          <Box as="dl">
            {details.map(({ key, value }) => (
              <Grid
                key={key}
                templateColumns="110px minmax(0, 1fr)"
                alignItems="center"
                minH="9"
                gap="3"
                borderBottomWidth="1px"
                borderColor="border.subtle"
              >
                <Text as="dt" fontSize="sm" color="text.muted">
                  {t(`detail.fields.${key}`)}
                </Text>
                <Box as="dd" fontSize="sm" fontWeight="500" minW={0}>
                  {value}
                </Box>
              </Grid>
            ))}
          </Box>

          {template.rejectedReason && (
            <Text
              px="3"
              py="2.5"
              borderRadius="lg"
              bg="status.error.bg"
              color="status.error.fg"
              fontSize="sm"
            >
              {t("rejectedReason", { reason: template.rejectedReason })}
            </Text>
          )}

          {template.variables.length > 0 && (
            <Stack gap="3" role="group" aria-label={t("detail.variables")}>
              <Text textStyle="label" color="text.secondary">
                {t("detail.variables")}
              </Text>
              {template.variables.map(({ key, component, label, example }) => (
                <FormField
                  key={key}
                  label={t(`picker.variable.${component}`, { label })}
                  placeholder={
                    example ? t("picker.example", { example }) : undefined
                  }
                  value={values[key] ?? ""}
                  onChange={(value) =>
                    setValues((current) => ({ ...current, [key]: value }))
                  }
                />
              ))}
            </Stack>
          )}

          {isApproved && !template.canSend && (
            <Text fontSize="xs" color="text.muted">
              {t("notSupported")}
            </Text>
          )}
        </Stack>

        <TemplateChatPreview
          key={`${template.id}:${i18n.language}`}
          template={template}
          values={values}
          senderName={deviceNames[0] ?? template.name}
        />
      </Grid>
    </AppModal>
  );
});
