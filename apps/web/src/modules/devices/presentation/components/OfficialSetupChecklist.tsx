import type { ReactNode } from "react";
import {
  Box,
  Button,
  Code,
  Flex,
  Skeleton,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { Notice } from "@/shared/components/ui/Notice";
import { useOfficialSetup } from "@/modules/devices/presentation/hooks/useOfficialDevices";

/** What is left to do in Meta's console, so that its webhooks get here. */
export function OfficialSetupChecklist() {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const { data: setup, isError, refetch } = useOfficialSetup();

  if (isError && !setup) {
    return (
      <Notice tone="error">
        <Flex align="center" justify="space-between" gap={3} wrap="wrap">
          {t("setup.error")}
          <Button size="xs" variant="outline" onClick={() => void refetch()}>
            {tc("actions.retry")}
          </Button>
        </Flex>
      </Notice>
    );
  }

  return (
    <Box data-cy="official-setup">
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("setup.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t("setup.description")}
      </Text>
      <Stack as="ol" gap={4} listStyleType="none">
        <Step number={1} text={t("setup.steps.webhook")}>
          <SetupValue
            label={t("setup.callbackUrl")}
            copyLabel={t("setup.copyCallbackUrl")}
            value={setup?.callbackUrl}
          />
          <SetupValue
            label={t("setup.verifyToken")}
            copyLabel={t("setup.copyVerifyToken")}
            value={setup?.verifyToken}
          />
        </Step>
        <Step number={2} text={t("setup.steps.fields")}>
          <Flex as="ul" listStyleType="none" gap={1.5} wrap="wrap">
            {setup?.fields.map((field) => (
              <li key={field}>
                <Code fontSize="xs">{field}</Code>
              </li>
            ))}
          </Flex>
        </Step>
        <Step number={3} text={t("setup.steps.live")} />
        <Step number={4} text={t("setup.steps.test")} />
      </Stack>
    </Box>
  );
}

interface StepProps {
  number: number;
  text: string;
  children?: ReactNode;
}

function Step({ number, text, children }: StepProps) {
  return (
    <Flex as="li" gap={3}>
      <Flex
        align="center"
        justify="center"
        boxSize={5}
        flexShrink={0}
        borderRadius="full"
        bg="bg.muted"
        textStyle="numeric"
        fontSize="2xs"
        fontWeight="600"
        color="text.secondary"
        aria-hidden="true"
      >
        {number}
      </Flex>
      <Stack gap={2} flex="1" minW={0}>
        <Text fontSize="sm" color="text.primary">
          {text}
        </Text>
        {children}
      </Stack>
    </Flex>
  );
}

interface SetupValueProps {
  label: string;
  copyLabel: string;
  /** Missing while it loads. */
  value: string | undefined;
}

function SetupValue({ label, copyLabel, value }: SetupValueProps) {
  return (
    <Box>
      <Text textStyle="caption" color="text.muted">
        {label}
      </Text>
      {value === undefined ? (
        <Skeleton h={6} />
      ) : (
        <Flex align="center" gap={1}>
          <Text
            textStyle="numeric"
            fontSize="sm"
            color="text.primary"
            wordBreak="break-all"
          >
            {value}
          </Text>
          <CopyButton value={value} ariaLabel={copyLabel} size="xs" />
        </Flex>
      )}
    </Box>
  );
}
