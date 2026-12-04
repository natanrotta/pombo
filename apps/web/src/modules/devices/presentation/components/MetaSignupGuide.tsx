import type { Ref } from "react";
import { Box, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Step } from "@/modules/devices/presentation/components/SetupChecklist";
import type { MetaSignupKind } from "@/modules/devices/presentation/hooks/useMetaSignup";

const NEEDS: Record<MetaSignupKind, string[]> = {
  WHATSAPP_OFFICIAL: ["admin", "number", "inUse"],
  INSTAGRAM: ["professional", "page", "access"],
};

const NEXT: Record<MetaSignupKind, string[]> = {
  WHATSAPP_OFFICIAL: ["test", "webhooks"],
  INSTAGRAM: ["access", "test", "webhooks"],
};

interface MetaSignupGuideProps {
  kind: MetaSignupKind;
  /** The sentence that takes the focus when this step shows. */
  leadRef?: Ref<HTMLParagraphElement>;
}

/** What the login asks for, in one sentence and three checks: the only text
 *  before Meta's button. The flow itself shows the rest. */
export function MetaSignupGuide({ kind, leadRef }: MetaSignupGuideProps) {
  const { t } = useTranslation("devices");
  return (
    <Stack gap={3} data-cy="meta-signup-guide">
      <Text
        ref={leadRef}
        tabIndex={-1}
        outline="none"
        fontSize="sm"
        color="text.primary"
      >
        {t(`create.guide.${kind}.lead`)}
      </Text>
      <Stack
        as="ul"
        gap={1}
        ps={7}
        pe={3.5}
        py={3}
        listStyleType="disc"
        bg="bg.muted"
        borderRadius="lg"
      >
        {NEEDS[kind].map((need) => (
          <Text as="li" key={need} fontSize="sm" color="text.secondary">
            {t(`create.guide.${kind}.needs.${need}`)}
          </Text>
        ))}
      </Stack>
    </Stack>
  );
}

/** What is left after the login: shown with the one-time secret. */
export function MetaNextSteps({ kind }: { kind: MetaSignupKind }) {
  const { t } = useTranslation("devices");
  return (
    <Box data-cy="meta-next-steps">
      <Text textStyle="label" color="text.primary" mb={2}>
        {t("create.next.title")}
      </Text>
      <Stack as="ol" gap={2} listStyleType="none">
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
