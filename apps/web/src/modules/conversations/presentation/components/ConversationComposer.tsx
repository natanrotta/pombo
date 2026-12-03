import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { chakra, Flex, Icon, IconButton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  ErrorCodes,
  INSTAGRAM_COMMENT_MAX,
  INSTAGRAM_TEXT_MAX_BYTES,
  OFFICIAL_TEXT_MAX,
} from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { FiInbox, FiMessageCircle, FiX } from "@/shared/components/icons";
import { ReplyChip } from "@/shared/components/chat/ReplyChip";
import { Notice } from "@/shared/components/ui/Notice";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import type { Device } from "@/modules/devices";
import {
  TemplatePicker,
  toTemplateContent,
  type FilledTemplate,
} from "@/modules/templates";
import { templatePreviewOf, type PreviewContent } from "@/modules/messaging";
import {
  commentBudget,
  messageBudget,
  useReplyInteraction,
  type InstagramInteraction,
  type ReplyKind,
} from "@/modules/instagram";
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

/** The answer being written goes to this comment or mention, in this way. */
export interface ReplyTarget {
  interactionId: string;
  kind: ReplyKind;
}

type ReplyMode = "public" | "direct";

/** Where the answer being written goes: the Direct as a message, or a
 *  comment or mention, in public or in private. */
type Aim = { kind: "DM" } | ReplyTarget;

const DM: Aim = { kind: "DM" };

const sameAim = (a: Aim | null, b: Aim | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    (a.kind === "DM" ||
      (b.kind !== "DM" && a.interactionId === b.interactionId)));

const canReply = (interaction: InstagramInteraction, kind: ReplyKind) =>
  kind === "PUBLIC"
    ? interaction.canReplyInPublic
    : interaction.canReplyInPrivate;

interface ConversationComposerProps {
  chat: Chat;
  device: Device;
  messagingWindow: MessagingWindow;
  /** The comments and mentions of the conversation on screen, oldest first. */
  interactions: readonly InstagramInteraction[];
  /** The one chosen on its card or here; `null` for the default. */
  replyTarget: ReplyTarget | null;
  /** Must be stable. */
  onReplyTargetChange: (target: ReplyTarget | null) => void;
  /** The message the next send quotes; on Instagram, not while a comment or
   *  a mention is being answered. */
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
 * an Instagram chat with nothing left to answer says so.
 *
 * On Instagram an answer goes in the Direct while the window is open, or to a
 * comment or mention, in public or in private (once per comment, as Meta
 * allows). Where it goes is chosen while the draft is empty (the card's
 * choice, else a default) and never changes under a draft: if it becomes
 * impossible, sending waits for an explicit choice.
 */
export function ConversationComposer({
  chat,
  device,
  messagingWindow,
  interactions,
  replyTarget,
  onReplyTargetChange,
  quote = null,
  onQuoteClear = noop,
  focusRequest = 0,
  onSend,
}: ConversationComposerProps) {
  const { t } = useTranslation("conversations");
  const { t: ti } = useTranslation("instagram");
  const { showSuccess } = useNotify();
  const reply = useReplyInteraction();
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  /** Bumped when the quote is dropped here: the field takes the focus back
   *  from the chip that is gone. */
  const [ownFocusRequest, setOwnFocusRequest] = useState(0);
  const hasDraft = draft.trim() !== "";

  const isOfficial = device.type === "WHATSAPP_OFFICIAL";
  const isInstagram = device.type === "INSTAGRAM";
  const isWindowOpen = messagingWindow.state === "open";
  const writeState = writeStateOf(device);
  const queues = writeState === "queued";
  const isBlocked = writeState === "blocked";

  // Instagram: where the answer goes.
  const findInteraction = (aim: Aim | null) =>
    aim && aim.kind !== "DM"
      ? interactions.find(({ id }) => id === aim.interactionId)
      : undefined;
  const isPossible = (aim: Aim | null): boolean => {
    if (aim === null) return false;
    if (aim.kind === "DM") return !isInstagram || isWindowOpen;
    const interaction = findInteraction(aim);
    return interaction !== undefined && canReply(interaction, aim.kind);
  };
  const newest = (kind: ReplyKind) => newestReplyable(interactions, kind);
  const defaultAim = (): Aim | null => {
    if (!isInstagram || isWindowOpen) return DM;
    const publicOne = newest("PUBLIC");
    if (publicOne) return { interactionId: publicOne.id, kind: "PUBLIC" };
    const privateOne = newest("PRIVATE");
    if (privateOne) return { interactionId: privateOne.id, kind: "PRIVATE" };
    return null;
  };
  const desired = isPossible(replyTarget) ? replyTarget : defaultAim();

  const [aim, setAim] = useState<Aim | null>(desired);
  const [seenChoice, setSeenChoice] = useState(replyTarget);
  let nextAim = aim;
  if (seenChoice !== replyTarget) {
    // Chosen on a card: that is where it goes now.
    setSeenChoice(replyTarget);
    nextAim = desired;
  } else if (!hasDraft) {
    nextAim = desired;
  }
  if (!sameAim(nextAim, aim)) setAim(nextAim);

  /** A choice made here: it applies at once, even under a draft. */
  const choose = (next: Aim | null) => {
    setAim(next);
    onReplyTargetChange(next && next.kind !== "DM" ? next : null);
  };

  const aimed = findInteraction(nextAim);
  const target =
    aimed && nextAim && nextAim.kind !== "DM"
      ? { interaction: aimed, kind: nextAim.kind }
      : null;
  const isChosen =
    replyTarget !== null && sameAim(replyTarget, nextAim) && target !== null;
  // An answer to a comment quotes nothing.
  const activeQuote = target ? null : quote;
  // Nothing at all can be answered now.
  const isInstagramClosed = isInstagram && desired === null;
  // Where it was going is closed now (the window, the one private answer):
  // the user chooses again.
  const needsChoice =
    isInstagram && !isInstagramClosed && hasDraft && !isPossible(nextAim);
  const hasReplyMode =
    isInstagram &&
    interactions.some((one) => one.canReplyInPublic || one.canReplyInPrivate);
  const mode: ReplyMode = nextAim?.kind === "PUBLIC" ? "public" : "direct";

  // One key per answer: trying the same text to the same comment again posts
  // it once. The API ties a key to what it carried, so another text or
  // comment takes a new one, and so does a refusal of Meta, final for its key.
  const lastTry = useRef<{ key: string; answer: string } | null>(null);
  const keyFor = (answer: string) => {
    if (lastTry.current?.answer !== answer) {
      lastTry.current = { key: newIdempotencyKey(), answer };
    }
    return lastTry.current.key;
  };

  const handleMode = (next: ReplyMode) => {
    const current = target?.interaction;
    if (next === "public") {
      const interaction =
        current && current.canReplyInPublic ? current : newest("PUBLIC");
      if (interaction)
        choose({ interactionId: interaction.id, kind: "PUBLIC" });
      return;
    }
    if (isWindowOpen) {
      choose(DM);
      return;
    }
    const interaction =
      current && current.canReplyInPrivate ? current : newest("PRIVATE");
    if (interaction) choose({ interactionId: interaction.id, kind: "PRIVATE" });
  };

  const handleSubmit = async (content: ComposerContent): Promise<boolean> => {
    if (needsChoice) return false;
    if (target) {
      const { interaction, kind } = target;
      try {
        await reply.mutateAsync({
          interaction,
          kind,
          text: content.text,
          idempotencyKey: keyFor(
            JSON.stringify([interaction.id, kind, content.text]),
          ),
        });
        showSuccess(ti(`replied.${kind}`));
        lastTry.current = null;
        // The next answer goes where the default says, chosen anew.
        onReplyTargetChange(null);
        return true;
      } catch (error) {
        // The toast says why.
        if (
          error instanceof AppError &&
          (error.code === ErrorCodes.META_REQUEST_FAILED ||
            error.code === ErrorCodes.IDEMPOTENCY_KEY_CONFLICT)
        ) {
          lastTry.current = null;
        }
        return false;
      }
    }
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

  const placeholder = target
    ? t(
        target.kind === "PUBLIC"
          ? "composer.placeholder.public"
          : "composer.placeholder.privateReply",
      )
    : t(
        hasReplyMode
          ? "composer.placeholder.direct"
          : chat.isGroup
            ? "composer.placeholder.group"
            : "composer.placeholder.default",
      );

  const modeHeader =
    hasReplyMode && !isInstagramClosed ? (
      <Stack gap="1.5" ps="2.5" pe="2" pt="2">
        <Flex align="center" gap="2.5" wrap="wrap">
          <SegmentedControl<ReplyMode>
            ariaLabel={t("replyMode.label")}
            value={mode}
            onChange={handleMode}
            options={[
              {
                value: "public",
                label: t("replyMode.public"),
                icon: <FiMessageCircle />,
                disabled: !newest("PUBLIC") && mode !== "public",
              },
              {
                value: "direct",
                label: t("replyMode.direct"),
                icon: <FiInbox />,
                disabled:
                  !isWindowOpen && !newest("PRIVATE") && mode !== "direct",
              },
            ]}
          />
          <chakra.span fontSize="xs" color="text.muted">
            {t(
              mode === "public"
                ? "replyMode.publicHint"
                : "replyMode.directHint",
            )}
          </chakra.span>
        </Flex>
        {target ? (
          <Flex
            align="center"
            gap="2"
            ps="2.5"
            py="1"
            borderStartWidth="2px"
            borderColor="border.default"
            fontSize="xs"
            data-cy="reply-target"
          >
            <chakra.span flex="1" minW={0} truncate color="text.secondary">
              <chakra.span fontWeight="600" color="text.primary">
                {t("replyMode.replyingTo", {
                  name: target.interaction.username
                    ? `@${target.interaction.username}`
                    : ti("unknownUser"),
                })}
              </chakra.span>
              {target.interaction.text ? ` · ${target.interaction.text}` : ""}
            </chakra.span>
            {isChosen ? (
              <IconButton
                variant={"quiet" as "ghost"}
                size="2xs"
                aria-label={t("replyMode.cancel")}
                onClick={() => choose(defaultAim())}
              >
                <Icon>
                  <FiX />
                </Icon>
              </IconButton>
            ) : null}
          </Flex>
        ) : null}
      </Stack>
    ) : null;

  const header =
    modeHeader || activeQuote ? (
      <>
        {modeHeader}
        {activeQuote ? (
          <ReplyChip
            author={activeQuote.author}
            text={activeQuote.text}
            fromMe={activeQuote.fromMe}
            onCancel={dropQuote}
          />
        ) : null}
      </>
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
      {needsChoice ? <Notice tone="info">{t("replyMode.lost")}</Notice> : null}
      <ChatComposer
        channel={device.type}
        placeholder={placeholder}
        text={draft}
        onTextChange={setDraft}
        isDisabled={isBlocked || isOfficialClosed || isInstagramClosed}
        isSendBlocked={needsChoice}
        isSending={reply.isPending}
        canAttach={!target}
        onChooseTemplate={isOfficial ? () => setIsPickerOpen(true) : undefined}
        budgetOf={
          target?.kind === "PUBLIC"
            ? commentBudget
            : isInstagram
              ? messageBudget
              : undefined
        }
        // Never fewer bytes than characters: the counter tells the rest.
        maxLength={
          target?.kind === "PUBLIC"
            ? INSTAGRAM_COMMENT_MAX
            : isInstagram
              ? INSTAGRAM_TEXT_MAX_BYTES
              : OFFICIAL_TEXT_MAX
        }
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

/** The newest comment or mention that still takes this kind of answer. */
const newestReplyable = (
  interactions: readonly InstagramInteraction[],
  kind: ReplyKind,
) => [...interactions].reverse().find((one) => canReply(one, kind));
