import { useCallback, useState, type KeyboardEvent } from "react";
import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  INSTAGRAM_TEXT_MAX_BYTES,
  OFFICIAL_TEXT_MAX,
} from "@pingo/shared-types";
import { ReplyChip } from "@/shared/components/chat/ReplyChip";
import { Notice } from "@/shared/components/ui/Notice";
import type { Device } from "@/modules/devices";
import {
  TemplatePicker,
  toTemplateContent,
  type FilledTemplate,
} from "@/modules/templates";
import { templatePreviewOf, type PreviewContent } from "@/modules/messaging";
import { messageBudget } from "@/modules/instagram";
import { ChatComposer } from "@/modules/conversations/presentation/components/ChatComposer";
import { ClosedWindowBar } from "@/modules/conversations/presentation/components/ClosedWindowBar";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import {
  composerSends,
  type ComposerContent,
} from "@/modules/conversations/presentation/utils/composerSends";
import { writeStateOf } from "@/modules/conversations/presentation/utils/messageActions";
import type { SendRequest } from "@/modules/conversations/presentation/utils/pendingSend";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

const noop = () => undefined;

/** The message the next send answers ("Respondendo a…"). */
export interface QuoteDraft {
  messageId: string;
  /** The channel's id of it, which the bubble of the send finds it by. */
  waMessageId: string;
  author: string | null;
  /** A line of it. */
  text: string;
  fromMe: boolean;
}

interface ConversationComposerProps {
  chat: Chat;
  device: Device;
  messagingWindow: MessagingWindow;
  /** The message the next send quotes. */
  quote?: QuoteDraft | null;
  /** Drops the quote: cancelled, or sent. Must be stable. */
  onQuoteClear?: () => void;
  /** Bumped to bring the focus to the field (a reply was asked). */
  focusRequest?: number;
  /** Must be stable. */
  onSend: (
    request: SendRequest,
    preview: PreviewContent,
    localSrc: string | null,
  ) => void;
}

/**
 * The bottom of a conversation. The composer stays mounted, so the draft and
 * its file outlive what blocks it for a while: an official number outside its
 * 24 h window offers only a model (a bar above the composer, announced), and
 * an Instagram chat writes in the Direct only while its window is open. A
 * comment or a mention is answered from its own message's menu, never here.
 */
export function ConversationComposer({
  chat,
  device,
  messagingWindow,
  quote = null,
  onQuoteClear = noop,
  focusRequest = 0,
  onSend,
}: ConversationComposerProps) {
  const { t } = useTranslation("conversations");
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  /** Bumped when the quote is dropped here: the field takes the focus back
   *  from the chip that is gone. */
  const [ownFocusRequest, setOwnFocusRequest] = useState(0);

  const isOfficial = device.type === "WHATSAPP_OFFICIAL";
  const isInstagram = device.type === "INSTAGRAM";
  const isWindowOpen = messagingWindow.state === "open";
  const writeState = writeStateOf(device);
  const queues = writeState === "queued";
  const isBlocked = writeState === "blocked";

  const isInstagramClosed = isInstagram && !isWindowOpen;
  const activeQuote = quote;

  const handleSubmit = async (content: ComposerContent): Promise<boolean> => {
    // The first message of the send quotes; a text that follows its file
    // goes on its own.
    composerSends(content, device.type).forEach((send, index) => {
      const quoted = index === 0 ? activeQuote : null;
      onSend(
        quoted
          ? {
              kind: "channel",
              message: send.message,
              replyToMessageId: quoted.messageId,
            }
          : { kind: "channel", message: send.message },
        quoted
          ? {
              ...send.preview,
              content: {
                ...send.preview.content,
                quotedWaMessageId: quoted.waMessageId,
              },
            }
          : send.preview,
        send.localSrc,
      );
    });
    if (activeQuote) onQuoteClear();
    return true;
  };

  const dropQuote = () => {
    onQuoteClear();
    setOwnFocusRequest((count) => count + 1);
  };

  // Esc in the field, or on the chip, drops the quote.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { target } = event;
    if (
      event.key === "Escape" &&
      activeQuote &&
      target instanceof HTMLElement &&
      // Not a field of a layer (the models), which is elsewhere in the page.
      event.currentTarget.contains(target) &&
      (target instanceof HTMLTextAreaElement ||
        target.closest('[data-cy="reply-chip"]') !== null)
    ) {
      event.preventDefault();
      dropQuote();
    }
  };

  const handleTemplate = useCallback(
    (filled: FilledTemplate) =>
      onSend(
        { kind: "template", message: toTemplateContent(filled) },
        templatePreviewOf(filled),
        null,
      ),
    [onSend],
  );

  const notice = isBlocked ? (
    <Notice tone="warning">{t("composer.blocked")}</Notice>
  ) : queues ? (
    <Notice tone="info">{t("composer.queued")}</Notice>
  ) : null;

  const isOfficialClosed = isOfficial && !isWindowOpen;
  const bar = isOfficialClosed ? (
    <ClosedWindowBar
      actionLabel={isBlocked ? undefined : t("closed.chooseTemplate")}
      onAction={() => setIsPickerOpen(true)}
    >
      {t(
        messagingWindow.state === "never" ? "closed.never" : "closed.template",
      )}
    </ClosedWindowBar>
  ) : isInstagramClosed ? (
    <ClosedWindowBar>
      {t(
        chat.lastInboundAt === null ? "closed.publicOnly" : "closed.instagram",
      )}
    </ClosedWindowBar>
  ) : null;

  const placeholder = t(
    isInstagram
      ? "composer.placeholder.direct"
      : chat.isGroup
        ? "composer.placeholder.group"
        : "composer.placeholder.default",
  );

  const header = activeQuote ? (
    <ReplyChip
      author={activeQuote.author}
      text={activeQuote.text}
      fromMe={activeQuote.fromMe}
      onCancel={dropQuote}
    />
  ) : null;

  return (
    <Stack
      gap="2"
      px="4"
      pt="2"
      pb="4"
      bg="chat.bg"
      flexShrink={0}
      onKeyDown={handleKeyDown}
    >
      {notice}
      {bar}
      <ChatComposer
        channel={device.type}
        placeholder={placeholder}
        text={draft}
        onTextChange={setDraft}
        isDisabled={isBlocked || isOfficialClosed || isInstagramClosed}
        canAttach
        onChooseTemplate={isOfficial ? () => setIsPickerOpen(true) : undefined}
        budgetOf={isInstagram ? messageBudget : undefined}
        // Never fewer bytes than characters: the counter tells the rest.
        maxLength={isInstagram ? INSTAGRAM_TEXT_MAX_BYTES : OFFICIAL_TEXT_MAX}
        header={header}
        focusRequest={focusRequest + ownFocusRequest}
        onSubmit={handleSubmit}
      />
      {isOfficial ? (
        <TemplatePicker
          deviceId={device.id}
          isOpen={isPickerOpen}
          onClose={() => setIsPickerOpen(false)}
          submitLabel={t("composer.sendTemplate")}
          onSubmit={handleTemplate}
        />
      ) : null}
    </Stack>
  );
}
