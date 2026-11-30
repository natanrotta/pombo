import { Box, Button, Flex, Icon, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiSend } from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { Notice } from "@/shared/components/ui/Notice";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { SelectField } from "@/shared/components/forms/SelectField";
import { NumberField } from "@/shared/components/forms/NumberField";
import { RecipientNumberField } from "@/modules/messaging/presentation/components/RecipientNumberField";
import { GroupRecipientField } from "@/modules/messaging/presentation/components/GroupRecipientField";
import { SandboxMessageFields } from "@/modules/messaging/presentation/components/SandboxMessageFields";
import type { SandboxComposerState } from "@/modules/messaging/presentation/hooks/useSandboxComposer";
import {
  MAX_BURST,
  PHONE_NOT_ON_WHATSAPP,
  clampCount,
} from "@/modules/messaging/presentation/utils/sandboxForm";

interface SandboxComposerProps {
  composer: SandboxComposerState;
}

/** The Sandbox's "request" panel: device, type, recipient, content and burst
 *  size, plus the send/clear actions. */
export function SandboxComposer({ composer }: SandboxComposerProps) {
  const { t } = useTranslation("sandbox");
  const { formData, errors, setField } = composer;

  const phoneError =
    errors.phone === PHONE_NOT_ON_WHATSAPP
      ? t("errors.phoneNotOnWhatsApp")
      : errors.phone
        ? t("errors.phoneInvalid")
        : undefined;

  return (
    <SectionCard>
      <Flex direction="column" gap={4}>
        <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
          <SelectField
            label={
              <Flex justify="space-between" align="center" gap={3} w="full">
                {t("fields.device")}
                {/* The option already says it. */}
                {/* No taller than the label, to keep the two fields aligned. */}
                <Box as="span" aria-hidden="true" my={-1}>
                  <DeviceTypeIcon type={formData.deviceType} showLabel />
                </Box>
              </Flex>
            }
            options={composer.deviceOptions}
            value={formData.deviceId}
            onChange={composer.handleDeviceChange}
            error={errors.deviceId ? t("errors.deviceRequired") : undefined}
          />
          <SelectField
            label={t("fields.type")}
            options={composer.typeOptions}
            value={formData.messageType}
            onChange={composer.handleTypeChange}
          />
        </SimpleGrid>

        {formData.messageType === "group" ? (
          <GroupRecipientField
            deviceId={formData.deviceId}
            value={formData.groupJid}
            onChange={(value) => setField("groupJid", value)}
            error={errors.groupJid ? t("errors.groupRequired") : undefined}
          />
        ) : (
          <Flex direction="column" gap={1.5}>
            <RecipientNumberField
              label={t("fields.phone")}
              placeholder={t("fields.phonePlaceholder")}
              value={formData.phone}
              onChange={(value) => setField("phone", composer.maskPhone(value))}
              error={phoneError}
              inputMode="tel"
              recents={composer.recents}
              onSelectRecent={(recent) =>
                setField("phone", composer.maskPhone(recent))
              }
              onRemoveRecent={composer.removeRecipient}
              onCommit={composer.rememberPhone}
            />
            {composer.finalPhone !== null && (
              <Text role="status" textStyle="caption" color="text.muted">
                {composer.finalPhone && (
                  <Text as="span" color="text.primary">
                    {t("fields.finalPhone", {
                      phone: composer.finalPhone,
                    })}{" "}
                  </Text>
                )}
                {t("fields.otherCountry")}
              </Text>
            )}
          </Flex>
        )}

        {composer.uploadsMedia && formData.messageType !== "template" && (
          <Notice tone="info">{t("windowHint")}</Notice>
        )}

        {composer.readyOptions.length > 0 && (
          <Flex
            direction="column"
            gap={2}
            role="group"
            aria-label={t("ready.title")}
          >
            <Text textStyle="label" color="text.primary">
              {t("ready.title")}
            </Text>
            <Flex gap={2} wrap="wrap">
              {composer.readyOptions.map(({ id, label }) => (
                <Button
                  key={id}
                  variant={
                    composer.selectedReadyId === id ? "solid" : "outline"
                  }
                  aria-pressed={composer.selectedReadyId === id}
                  size="xs"
                  onClick={() => composer.applyReadyMessage(id)}
                >
                  {label}
                </Button>
              ))}
            </Flex>
          </Flex>
        )}

        <SandboxMessageFields
          formData={formData}
          errors={errors}
          onChange={setField}
        />

        <Flex direction="column" gap={1}>
          <Box maxW="160px">
            <NumberField
              label={t("fields.count")}
              value={formData.count}
              onChange={(value) => setField("count", clampCount(value))}
              min={1}
              max={MAX_BURST}
              error={errors.count ? t("errors.countInvalid") : undefined}
            />
          </Box>
          <Text fontSize="xs" color="text.secondary">
            {t("fields.countHelper")}
          </Text>
        </Flex>

        <Flex
          justify="flex-end"
          gap={2.5}
          pt={4}
          borderTopWidth="1px"
          borderColor="border.subtle"
        >
          <Button variant="outline" size="md" onClick={composer.handleReset}>
            {t("actions.clear")}
          </Button>
          <Button
            size="md"
            onClick={composer.handleSend}
            loading={composer.isSending}
          >
            <Icon boxSize={3.5}>
              <FiSend />
            </Icon>
            {t("actions.send")}
          </Button>
        </Flex>
      </Flex>
    </SectionCard>
  );
}
