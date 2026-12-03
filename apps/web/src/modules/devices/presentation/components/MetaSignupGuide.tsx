import { Box, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Step } from "@/modules/devices/presentation/components/SetupChecklist";
import type { MetaSignupKind } from "@/modules/devices/presentation/hooks/useMetaSignup";

const STEPS = ["login", "pick", "done"] as const;

const NEEDS: Record<MetaSignupKind, string[]> = {
  WHATSAPP_OFFICIAL: ["admin", "number", "inUse"],
  INSTAGRAM: ["professional", "page", "access"],
};

const NEXT: Record<MetaSignupKind, string[]> = {
  WHATSAPP_OFFICIAL: ["test", "webhooks"],
  INSTAGRAM: ["access", "test", "webhooks"],
};

/** What the login asks for, and what happens in it: shown above the buttons. */
export function MetaSignupGuide({ kind }: { kind: MetaSignupKind }) {
  const { t } = useTranslation("devices");
  return (
    <Stack gap={4} data-cy="meta-signup-guide">
      <Box>
        <Text textStyle="label" color="text.primary" mb={3}>
          {t("create.guide.howTitle")}
        </Text>
        <Stack as="ol" gap={3} listStyleType="none">
          {STEPS.map((step, index) => (
            <Step
              key={step}
              number={index + 1}
              text={t(`create.guide.${kind}.steps.${step}`)}
            />
          ))}
        </Stack>
      </Box>
      <Box bg="bg.muted" borderRadius="lg" px={3.5} py={3}>
        <Text textStyle="label" color="text.primary" mb={1.5}>
          {t("create.guide.needsTitle")}
        </Text>
        <Stack as="ul" gap={1} ps={4} listStyleType="disc">
          {NEEDS[kind].map((need) => (
            <Text as="li" key={need} fontSize="sm" color="text.secondary">
              {t(`create.guide.${kind}.needs.${need}`)}
            </Text>
          ))}
        </Stack>
      </Box>
    </Stack>
  );
}

/** What is left after the login: shown with the one-time secret. */
export function MetaNextSteps({ kind }: { kind: MetaSignupKind }) {
  const { t } = useTranslation("devices");
  return (
    <Box data-cy="meta-next-steps">
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("create.next.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t("create.next.description")}
      </Text>
      <Stack as="ol" gap={3} listStyleType="none">
        {NEXT[kind].map((step, index) => (
          <Step
            key={step}
            number={index + 1}
            text={t(`create.next.${kind}.${step}`)}
          />
        ))}
      </Stack>
    </Box>
  );
}
