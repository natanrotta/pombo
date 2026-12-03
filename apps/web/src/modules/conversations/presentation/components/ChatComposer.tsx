import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Box,
  chakra,
  Flex,
  Icon,
  IconButton,
  Progress,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import {
  FiArrowUp,
  FiFileText,
  FiPaperclip,
  FiX,
} from "@/shared/components/icons";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { EmojiPicker } from "@/shared/components/ui/EmojiPicker";
import { acceptOfChannel, useChannelFile } from "@/modules/messaging";
import { FilePicker } from "@/modules/official";
import type { TextBudget } from "@/modules/instagram";
import type { ComposerContent } from "@/modules/conversations/presentation/utils/composerSends";

/** The channel's own list of types (`accept`) is what the picker offers. */
const NO_OFFICIAL_TYPES = [] as const;

interface ChatComposerProps {
  channel: DeviceType;
  placeholder: string;
  /** The draft. It belongs to the caller, so it outlives what replaces the
   *  composer for a while (the closed window's bar). */
  text: string;
  onTextChange: (text: string) => void;
  /** Nothing can be written or sent now; what was written stays. */
  isDisabled?: boolean;
  /** It can be written, not sent: where it goes must be chosen first. */
  isSendBlocked?: boolean;
  /** A send is on its way and the draft waits for its answer. */
  isSending?: boolean;
  /** The file button; not for an answer to a comment. */
  canAttach?: boolean;
  /** The models button (official numbers). */
  onChooseTemplate?: () => void;
  /** How much of the channel's limit the text uses, when it counts it
   *  (Instagram counts bytes, and characters in a public answer). */
  budgetOf?: (text: string) => TextBudget;
  /** Characters the field takes. */
  maxLength: number;
  /** Above the field: the mode of an Instagram answer, the quote. */
  header?: ReactNode;
  /** Bumped to bring the focus to the field. */
  focusRequest?: number;
  /** Sends the draft. It is cleared when this says so (`true`), so a refused
   *  answer to a comment can be fixed and tried again. */
  onSubmit: (content: ComposerContent) => boolean | Promise<boolean>;
}

/**
 * The composer of a conversation (`.composer`): a field that grows with what
 * is written, up to a limit, then scrolls. Enter sends and Shift+Enter breaks
 * the line (Enter that confirms a word of an IME is neither). Below it: a file,
 * an emoji, a model on official numbers, the hint, and the send button.
 */
export function ChatComposer({
  channel,
  placeholder,
  text,
  onTextChange,
  isDisabled = false,
  isSendBlocked = false,
  isSending = false,
  canAttach = true,
  onChooseTemplate,
  budgetOf,
  maxLength,
  header,
  focusRequest = 0,
  onSubmit,
}: ChatComposerProps) {
  const { t } = useTranslation("conversations");
  const { t: ti } = useTranslation("instagram");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const noFileChange = useCallback(() => undefined, []);
  const upload = useChannelFile(null, channel, noFileChange);

  const message = text.trim();
  const budget = budgetOf ? budgetOf(text) : null;
  const hasFile = canAttach && upload.file !== null;
  const isUploading = hasFile && upload.media === null;
  const canSend =
    !isDisabled &&
    !isSendBlocked &&
    !isSending &&
    !isUploading &&
    !(budget?.isOver ?? false) &&
    (message !== "" || (hasFile && upload.media !== null));

  useEffect(() => {
    if (focusRequest > 0) fieldRef.current?.focus();
  }, [focusRequest]);

  // The newest draft: an answer can take a moment, and what is typed meanwhile
  // is not what went.
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  }, [text]);

  const send = async () => {
    if (!canSend) return;
    const sentText = text;
    const shouldClear = await onSubmit({
      text: message,
      media: hasFile ? upload.media : null,
      localSrc: hasFile ? upload.src : null,
    });
    if (!shouldClear) return;
    if (textRef.current === sentText) onTextChange("");
    if (hasFile) upload.clear();
    fieldRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also confirms a word in some keyboards (IME): that is not a send.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    void send();
  };

  const insertEmoji = (emoji: string) => {
    const field = fieldRef.current;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? text.length;
    if (text.length - (end - start) + emoji.length > maxLength) return;
    onTextChange(text.slice(0, start) + emoji + text.slice(end));
    const caret = start + emoji.length;
    requestAnimationFrame(() => field?.setSelectionRange(caret, caret));
  };

  return (
    <Box
      borderRadius="xl"
      bg="bg.panel"
      boxShadow="0 0 0 1px {colors.border.default}, {shadows.xs}"
      transition="box-shadow 0.2s"
      _focusWithin={{
        boxShadow: "0 0 0 1px {colors.border.focus}, {shadows.xs}",
      }}
      _motionReduce={{ transition: "none" }}
      data-cy="chat-composer"
    >
      {header}
      {hasFile || upload.error ? (
        <Flex
          align="center"
          gap="2"
          mx="2.5"
          mt="2.5"
          px="2.5"
          py="1.5"
          borderRadius="md"
          bg="bg.muted"
          fontSize="xs"
          data-cy="composer-file"
        >
          {upload.file ? (
            <>
              <Icon boxSize="3.5" color="text.muted" aria-hidden>
                <FiFileText />
              </Icon>
              <chakra.span flex="1" minW={0} truncate color="text.primary">
                {upload.file.name}
              </chakra.span>
              {upload.progress !== null ? (
                <Progress.Root
                  value={Math.round(upload.progress * 100)}
                  size="xs"
                  w="16"
                  aria-label={t("composer.uploading")}
                >
                  <Progress.Track>
                    <Progress.Range />
                  </Progress.Track>
                </Progress.Root>
              ) : null}
              <IconButton
                variant={"quiet" as "ghost"}
                size="2xs"
                aria-label={t("composer.removeFile")}
                onClick={upload.clear}
              >
                <Icon>
                  <FiX />
                </Icon>
              </IconButton>
            </>
          ) : (
            <chakra.span role="alert" color="status.error.fg">
              {upload.error}
            </chakra.span>
          )}
        </Flex>
      ) : null}
      <TextAreaField
        ref={fieldRef}
        aria-label={t("composer.label")}
        placeholder={placeholder}
        value={text}
        onChange={onTextChange}
        onKeyDown={handleKeyDown}
        rows={1}
        autoresize
        maxH="220px"
        overflowY="auto"
        resize="none"
        maxLength={maxLength}
        disabled={isDisabled}
        border="0"
        bg="transparent"
        px="3.5"
        pt="3"
        pb="1.5"
        fontSize={{ base: "16px", md: "md" }}
        lineHeight="1.5"
        _focusVisible={{ outline: "none", boxShadow: "none" }}
        data-cy="composer-field"
      />
      <Flex align="center" gap="0.5" ps="2" pe="1.5" pt="1" pb="1.5">
        {canAttach ? (
          <FilePicker
            ariaLabel={t("composer.attach")}
            allowed={NO_OFFICIAL_TYPES}
            accept={acceptOfChannel(channel)}
            onChoose={upload.choose}
          >
            {(open) => (
              <IconButton
                variant={"quiet" as "ghost"}
                size="xs"
                aria-label={t("composer.attach")}
                disabled={isDisabled}
                onClick={open}
              >
                <Icon boxSize="4">
                  <FiPaperclip />
                </Icon>
              </IconButton>
            )}
          </FilePicker>
        ) : null}
        <EmojiPicker
          label={t("composer.emoji")}
          onSelect={insertEmoji}
          finalFocusRef={fieldRef}
          isDisabled={isDisabled}
        />
        {onChooseTemplate ? (
          <IconButton
            variant={"quiet" as "ghost"}
            size="xs"
            aria-label={t("composer.templates")}
            disabled={isDisabled}
            onClick={onChooseTemplate}
            data-cy="composer-templates"
          >
            <Icon boxSize="4">
              <FiFileText />
            </Icon>
          </IconButton>
        ) : null}
        <chakra.span flex="1" />
        {budget ? (
          <chakra.span
            textStyle="numeric"
            fontSize="2xs"
            me="2"
            color={budget.isOver ? "status.error.fg" : "text.muted"}
            aria-live="polite"
            data-cy="composer-budget"
          >
            {ti(`counter.${budget.unit}`, {
              used: budget.used,
              max: budget.max,
            })}
          </chakra.span>
        ) : null}
        <chakra.span
          display={{ base: "none", md: "inline" }}
          fontSize="xs"
          color="text.muted"
          me="2"
        >
          {t("composer.hint")}
        </chakra.span>
        <IconButton
          size="xs"
          variant={canSend ? "solid" : "subtle"}
          aria-label={t("composer.send")}
          disabled={!canSend}
          loading={isSending}
          onClick={() => void send()}
          data-cy="composer-send"
        >
          <Icon boxSize="15px">
            <FiArrowUp />
          </Icon>
        </IconButton>
      </Flex>
      {budget?.isOver ? (
        <chakra.span
          display="block"
          px="3.5"
          pb="2"
          fontSize="xs"
          color="status.error.fg"
        >
          {ti(`tooLong.${budget.unit}`, { max: budget.max })}
        </chakra.span>
      ) : null}
    </Box>
  );
}
