import { useState, type FormEvent } from "react";
import { Box, Button, chakra, Flex, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/ui/field";
import { FormField } from "@/shared/components/forms/FormField";
import { CopyField } from "@/shared/components/ui/CopyField";
import { Panel } from "@/shared/components/ui/Panel";
import type { AuthUser } from "@/modules/auth";
import { ProfilePhoto } from "@/modules/settings/presentation/components/ProfilePhoto";
import { useSaveName } from "@/modules/settings/presentation/hooks/useProfile";

const FORM_ID = "profile-name";

interface ProfilePanelProps {
  user: AuthUser;
}

/**
 * Perfil: the photo, the name (saved with the button at the top, only while
 * it differs from the saved one and is not empty) and the e-mail, read-only.
 */
export function ProfilePanel({ user }: ProfilePanelProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const save = useSaveName();
  // `null` while untouched: then the field follows the saved name.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? user.name;
  const trimmed = value.trim();
  const isEmpty = trimmed === "";
  const canSave = !isEmpty && trimmed !== user.name && !save.isPending;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    save.mutate(trimmed, { onSuccess: () => setDraft(null) });
  };

  return (
    <Panel>
      <Flex align="center" gap="4" px="5" py="18px" wrap="wrap">
        <ProfilePhoto user={user} />
        <Flex direction="column" flex="1" minW="0">
          <Text fontSize="lg" fontWeight="600" color="text.primary" truncate>
            {user.name}
          </Text>
          <Text fontSize="sm" color="text.muted" truncate>
            {user.email}
          </Text>
        </Flex>
        <Button
          type="submit"
          form={FORM_ID}
          size="sm"
          disabled={!canSave}
          loading={save.isPending}
          data-cy="profile-save"
        >
          {tc("actions.save")}
        </Button>
      </Flex>
      <Box
        px="5"
        pt="18px"
        pb="22px"
        borderTopWidth="1px"
        borderColor="border.subtle"
      >
        <Box mb="3.5">
          <Text as="h2" textStyle="sectionTitle" color="text.primary">
            {t("profile.personalData")}
          </Text>
          <Text fontSize="xs" color="text.muted" mt="0.5">
            {t("profile.personalDataDescription")}
          </Text>
        </Box>
        <SimpleGrid columns={{ base: 1, md: 2 }} gap="3.5">
          <chakra.form id={FORM_ID} onSubmit={handleSubmit} noValidate>
            <FormField
              label={t("profile.name")}
              value={value}
              onChange={setDraft}
              error={isEmpty ? t("profile.nameRequired") : undefined}
              autoComplete="name"
              data-cy="profile-name"
            />
          </chakra.form>
          <Field
            label={t("profile.email")}
            helperText={t("profile.emailHelper")}
          >
            <Box w="full">
              <CopyField
                value={user.email}
                copyLabel={t("profile.copyEmail")}
                isMono={false}
              />
            </Box>
          </Field>
        </SimpleGrid>
      </Box>
    </Panel>
  );
}
