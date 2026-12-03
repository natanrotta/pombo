import { Button, chakra, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FACEBOOK_BLUE,
  FACEBOOK_BLUE_ACTIVE,
  FacebookMark,
  FiChevronRight,
  InstagramTile,
} from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import type {
  CreatedDevice,
  InstagramLogin,
  MetaLogin,
} from "@/modules/devices/domain/entities/Device";
import { useInstagramLoginSignup } from "@/modules/devices/presentation/hooks/useInstagramLoginSignup";
import {
  useMetaSignup,
  type MetaSignupChoice,
  type MetaSignupKind,
} from "@/modules/devices/presentation/hooks/useMetaSignup";

interface SignupCallbacks {
  /** The name typed in the form, if any. */
  name: string;
  disabled: boolean;
  onCreated: (device: CreatedDevice) => void;
  onOutcomeUnknown: () => void;
}

interface MetaSignupSectionProps extends SignupCallbacks {
  kind: MetaSignupKind;
  /** The login with Facebook; null when the server has none. */
  login: MetaLogin | null;
  /** Instagram's own login (no Facebook Page); only for Instagram. */
  instagramLogin: InstagramLogin | null;
}

/**
 * The logins above the manual form, which stays below them: Meta's blue
 * button (with the numbers or accounts it reaches when there is more than one)
 * and, for Instagram, the login of Instagram itself for an account with no
 * Facebook Page.
 */
export function MetaSignupSection({
  kind,
  login,
  instagramLogin,
  ...callbacks
}: MetaSignupSectionProps) {
  const { t } = useTranslation("devices");
  return (
    <Stack gap={4}>
      {login && <FacebookSignup kind={kind} login={login} {...callbacks} />}
      {instagramLogin && (
        <InstagramLoginSignup login={instagramLogin} {...callbacks} />
      )}
      <Flex align="center" gap={3} aria-hidden>
        <chakra.hr flex="1" borderColor="border.default" />
        <Text fontSize="xs" color="text.muted">
          {t("create.signup.orManual")}
        </Text>
        <chakra.hr flex="1" borderColor="border.default" />
      </Flex>
    </Stack>
  );
}

const loginButtonStyle = {
  bg: FACEBOOK_BLUE,
  color: "white",
  _hover: { bg: FACEBOOK_BLUE_ACTIVE },
  _active: { bg: FACEBOOK_BLUE_ACTIVE },
  size: "lg",
  width: "full",
} as const;

function InstagramLoginSignup({
  login,
  name,
  disabled,
  onCreated,
  onOutcomeUnknown,
}: SignupCallbacks & { login: InstagramLogin }) {
  const { t } = useTranslation("devices");
  const signup = useInstagramLoginSignup({
    login,
    name,
    onCreated,
    onOutcomeUnknown,
  });
  return (
    <Stack gap={2}>
      <Button
        data-cy="meta-signup-INSTAGRAM_LOGIN"
        onClick={() => void signup.start()}
        loading={signup.isBusy}
        disabled={disabled}
        {...loginButtonStyle}
      >
        <InstagramTile />
        {t("create.signup.button.INSTAGRAM_LOGIN")}
      </Button>
      <Text fontSize="xs" color="text.muted" textAlign="center">
        {t(
          signup.isWaiting
            ? "create.signup.instagramWaiting"
            : "create.signup.helper.INSTAGRAM_LOGIN",
        )}
      </Text>
      {signup.wasRefused && (
        <Notice tone="warning">
          {t("create.signup.problem.instagramRefused")}
        </Notice>
      )}
    </Stack>
  );
}

function FacebookSignup({
  kind,
  login,
  name,
  disabled,
  onCreated,
  onOutcomeUnknown,
}: SignupCallbacks & { kind: MetaSignupKind; login: MetaLogin }) {
  const { t } = useTranslation("devices");
  const signup = useMetaSignup({
    kind,
    login,
    name,
    onCreated,
    onOutcomeUnknown,
  });

  return (
    <Stack gap={4}>
      <Stack gap={2}>
        <Button
          data-cy={`meta-signup-${kind}`}
          onClick={() => void signup.start()}
          loading={signup.isBusy}
          disabled={disabled || !signup.isReady}
          {...loginButtonStyle}
        >
          <FacebookMark />
          {t(`create.signup.button.${kind}`)}
        </Button>
        <Text fontSize="xs" color="text.muted" textAlign="center">
          {t(`create.signup.helper.${kind}`)}
        </Text>
      </Stack>

      {signup.problem && (
        <Notice tone="warning">
          {t(`create.signup.problem.${signup.problem}`)}
        </Notice>
      )}

      {signup.choices && (
        <Stack
          gap={2}
          role="group"
          aria-label={t(`create.signup.choose.${kind}`)}
        >
          <Text textStyle="label" color="text.primary">
            {t(`create.signup.choose.${kind}`)}
          </Text>
          {signup.choices.map((choice) => (
            <ChoiceOption
              key={choice.id}
              choice={choice}
              disabled={signup.isBusy}
              onChoose={signup.choose}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

interface ChoiceOptionProps {
  choice: MetaSignupChoice;
  disabled: boolean;
  onChoose: (choice: MetaSignupChoice) => void;
}

function ChoiceOption({ choice, disabled, onChoose }: ChoiceOptionProps) {
  return (
    <chakra.button
      type="button"
      data-cy="meta-signup-choice"
      disabled={disabled}
      onClick={() => onChoose(choice)}
      display="flex"
      alignItems="center"
      gap="3"
      px="3.5"
      py="2.5"
      textAlign="start"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.default"
      borderRadius="lg"
      cursor="pointer"
      _hover={{ bg: "bg.muted", borderColor: "border.strong" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
      _disabled={{ cursor: "not-allowed", opacity: 0.7 }}
    >
      <Stack gap="0.5" flex="1" minW={0}>
        <Text textStyle="label" color="text.primary">
          {choice.title}
        </Text>
        {choice.detail && (
          <Text fontSize="xs" color="text.muted">
            {choice.detail}
          </Text>
        )}
      </Stack>
      <FiChevronRight aria-hidden />
    </chakra.button>
  );
}
