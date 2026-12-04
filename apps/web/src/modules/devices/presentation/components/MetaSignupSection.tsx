import { memo, useEffect, useId, useRef, type Ref } from "react";
import {
  Box,
  Button,
  chakra,
  Flex,
  Icon,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FACEBOOK_BLUE,
  FACEBOOK_BLUE_ACTIVE,
  FacebookMark,
  FiChevronRight,
} from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { Notice } from "@/shared/components/ui/Notice";
import { MetaSignupGuide } from "@/modules/devices/presentation/components/MetaSignupGuide";
import type {
  MetaSignupChoice,
  MetaSignupKind,
  MetaSignupState,
} from "@/modules/devices/presentation/hooks/useMetaSignup";

interface MetaSignupSectionProps {
  kind: MetaSignupKind;
  /** Which step shows (`useMetaSignup`). */
  state: MetaSignupState;
  /** The SDK is loaded: Meta's button can open its window. */
  isReady: boolean;
  onStart: () => void;
  onChoose: (choice: MetaSignupChoice) => void;
  onRetry: () => void;
}

const loginButtonStyle = {
  bg: FACEBOOK_BLUE,
  color: "white",
  _hover: { bg: FACEBOOK_BLUE_ACTIVE },
  _active: { bg: FACEBOOK_BLUE_ACTIVE },
  size: "lg",
  width: "full",
} as const;

/**
 * The only way to connect Meta's channels, one step on screen at a time: what
 * the login asks for and Meta's blue button; the wait; the numbers or accounts
 * to pick from, when the login reaches several; or what went wrong, with a way
 * back to the button. Each step takes the focus when it shows.
 */
export function MetaSignupSection({
  kind,
  state,
  isReady,
  onStart,
  onChoose,
  onRetry,
}: MetaSignupSectionProps) {
  const { t } = useTranslation("devices");
  const chooseTitleId = useId();
  const problemId = useId();
  const focusRef = useRef<HTMLElement>(null);
  const { step } = state;

  useEffect(() => {
    focusRef.current?.focus();
  }, [step]);

  return (
    <Box>
      {/* Always there, so a screen reader hears the wait when it starts. */}
      <Box aria-live="polite">
        {state.step === "waiting" && (
          <Flex
            ref={focusRef as Ref<HTMLDivElement>}
            tabIndex={-1}
            outline="none"
            data-cy="meta-signup-waiting"
            direction="column"
            align="center"
            gap={3}
            py={8}
            textAlign="center"
          >
            <Spinner size="sm" color="text.muted" aria-hidden />
            <Text fontSize="sm" color="text.secondary">
              {t(
                state.phase === "login"
                  ? "create.signup.waiting.login"
                  : "create.signup.waiting.connecting",
              )}
            </Text>
          </Flex>
        )}
      </Box>

      {state.step === "intro" && (
        <Stack gap={5}>
          <MetaSignupGuide
            kind={kind}
            leadRef={focusRef as Ref<HTMLParagraphElement>}
          />
          <Stack gap={2}>
            <Button
              data-cy={`meta-signup-${kind}`}
              onClick={onStart}
              disabled={!isReady}
              {...loginButtonStyle}
            >
              <FacebookMark />
              {t(`create.signup.button.${kind}`)}
            </Button>
            <Text fontSize="xs" color="text.muted" textAlign="center">
              {t("create.signup.helper")}
            </Text>
          </Stack>
        </Stack>
      )}

      {state.step === "choose" && (
        <Stack
          gap={3}
          role="group"
          aria-labelledby={chooseTitleId}
          data-cy="meta-signup-choose"
        >
          <Text
            as="h3"
            id={chooseTitleId}
            textStyle="label"
            color="text.primary"
          >
            {t(`create.signup.choose.${kind}`)}
          </Text>
          <Stack gap={2}>
            {state.choices.map((choice, index) => (
              <ChoiceOption
                key={choice.id}
                kind={kind}
                choice={choice}
                buttonRef={
                  index === 0 ? (focusRef as Ref<HTMLButtonElement>) : undefined
                }
                onChoose={onChoose}
              />
            ))}
          </Stack>
        </Stack>
      )}

      {state.step === "problem" && (
        <Stack gap={4} align="flex-start" data-cy="meta-signup-problem">
          <Box id={problemId} w="full">
            <Notice tone="error" title={t("create.signup.problem.title")}>
              {state.problem.kind === "failed"
                ? (state.problem.message ?? t("create.signup.problem.failed"))
                : state.problem.kind === "nothingFound"
                  ? t(`create.signup.problem.nothingFound.${kind}`)
                  : t("create.signup.problem.sdkUnavailable")}
            </Notice>
          </Box>
          <Button
            ref={focusRef as Ref<HTMLButtonElement>}
            size="sm"
            variant="outline"
            aria-describedby={problemId}
            onClick={onRetry}
          >
            {t("create.signup.retry")}
          </Button>
        </Stack>
      )}
    </Box>
  );
}

interface ChoiceOptionProps {
  kind: MetaSignupKind;
  choice: MetaSignupChoice;
  buttonRef?: Ref<HTMLButtonElement>;
  onChoose: (choice: MetaSignupChoice) => void;
}

/** A number or an account of the login: the channel, what it is called there
 *  (the number, the @username) and whose it is (the verified name, the Page). */
const ChoiceOption = memo(function ChoiceOption({
  kind,
  choice,
  buttonRef,
  onChoose,
}: ChoiceOptionProps) {
  return (
    <chakra.button
      ref={buttonRef}
      type="button"
      data-cy="meta-signup-choice"
      onClick={() => onChoose(choice)}
      display="flex"
      alignItems="center"
      gap="3"
      px="3.5"
      py="3"
      textAlign="start"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.default"
      borderRadius="xl"
      cursor="pointer"
      transition="border-color 150ms ease, background-color 150ms ease"
      _hover={{ bg: "bg.muted", borderColor: "border.strong" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
    >
      <Flex aria-hidden align="center" justify="center" flexShrink={0}>
        <DeviceTypeIcon type={kind} boxSize={9} />
      </Flex>
      <Stack gap="0.5" flex="1" minW={0}>
        <Text textStyle="label" color="text.primary" truncate>
          {choice.title}
        </Text>
        {choice.detail && (
          <Text fontSize="xs" color="text.muted" truncate>
            {choice.detail}
          </Text>
        )}
      </Stack>
      <Icon boxSize="4" color="text.muted" aria-hidden>
        <FiChevronRight />
      </Icon>
    </chakra.button>
  );
});
