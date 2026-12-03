import { useRef, useState } from "react";
import { Box, chakra, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  ErrorCodes,
  INSTAGRAM_COMMENT_MAX,
  INSTAGRAM_TEXT_MAX_BYTES,
} from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import {
  commentBudget,
  messageBudget,
  useReplyInteraction,
  type InstagramInteraction,
  type ReplyKind,
} from "@/modules/instagram";

export interface InteractionReplyAsk {
  interaction: InstagramInteraction;
  kind: ReplyKind;
}

interface InteractionReplyDialogProps {
  /** The comment or mention being answered, and how; `null`: closed. */
  ask: InteractionReplyAsk | null;
  onClose: () => void;
}

/**
 * The answer to a comment or a mention, asked from its message's menu: in
 * public (under the comment) or in private (once, in the Direct). The
 * conversation's own field stays the chat.
 */
export function InteractionReplyDialog({
  ask,
  onClose,
}: InteractionReplyDialogProps) {
  const { t } = useTranslation("instagram");
  const { t: tc } = useTranslation("conversations");
  const { showSuccess } = useNotify();
  const reply = useReplyInteraction();

  // The dialog stays mounted and only opens: one mounted already open, while
  // the menu that asked for it is still closing, takes the focus going back
  // to the menu for a click outside and closes at once. The last ask stays
  // drawn while it closes; every new one starts a fresh draft.
  const [view, setView] = useState<{
    ask: InteractionReplyAsk;
    seq: number;
  } | null>(null);
  if (ask && ask !== view?.ask) {
    setView({ ask, seq: (view?.seq ?? 0) + 1 });
  }
  const seq = view?.seq ?? 0;
  const [draft, setDraft] = useState({ seq: 0, text: "" });
  const text = draft.seq === seq ? draft.text : "";
  const setText = (value: string) => setDraft({ seq, text: value });

  const kind = view?.ask.kind ?? "PUBLIC";
  const isPublic = kind === "PUBLIC";
  const budget = isPublic ? commentBudget(text) : messageBudget(text);
  const canSend =
    ask !== null && text.trim() !== "" && !budget.isOver && !reply.isPending;

  // One key per answer: sending the same text again posts it once. Another
  // text takes a new one, and so does a refusal of Meta, final for its key.
  const lastTry = useRef<{ key: string; seq: number; text: string } | null>(
    null,
  );
  const keyFor = (value: string) => {
    if (lastTry.current?.seq !== seq || lastTry.current.text !== value) {
      lastTry.current = { key: newIdempotencyKey(), seq, text: value };
    }
    return lastTry.current.key;
  };

  const send = async () => {
    if (!canSend || !view) return;
    try {
      await reply.mutateAsync({
        interaction: view.ask.interaction,
        kind,
        text,
        idempotencyKey: keyFor(text),
      });
      showSuccess(t(`replied.${kind}`));
      onClose();
    } catch (error) {
      // The toast says why.
      if (
        error instanceof AppError &&
        (error.code === ErrorCodes.META_REQUEST_FAILED ||
          error.code === ErrorCodes.IDEMPOTENCY_KEY_CONFLICT)
      ) {
        lastTry.current = null;
      }
    }
  };

  const interaction = view?.ask.interaction;
  const author = interaction?.username
    ? `@${interaction.username}`
    : t("unknownUser");

  return (
    <AppModal
      isOpen={ask !== null}
      onClose={onClose}
      size="md"
      title={t(isPublic ? "action.replyPublic" : "action.replyPrivate")}
      primaryActionLabel={tc("composer.send")}
      onPrimaryAction={() => void send()}
      isPrimaryLoading={reply.isPending}
      isPrimaryDisabled={!canSend}
    >
      <chakra.form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        noValidate
        data-cy="interaction-reply"
      >
        <Stack gap="3">
          <Box
            ps="2.5"
            py="1"
            borderStartWidth="2px"
            borderColor="border.default"
            fontSize="sm"
          >
            <Text fontWeight="600" color="text.primary">
              {author}
            </Text>
            {interaction?.text ? (
              <Text color="text.secondary" lineClamp={3}>
                {interaction.text}
              </Text>
            ) : null}
          </Box>
          <Text fontSize="xs" color="text.muted">
            {t(isPublic ? "replyHint.PUBLIC" : "replyHint.PRIVATE")}
          </Text>
          <TextAreaField
            aria-label={t(
              isPublic ? "action.replyPublic" : "action.replyPrivate",
            )}
            value={text}
            onChange={setText}
            autoFocus
            rows={4}
            resize="none"
            // Never fewer bytes than characters: the counter tells the rest.
            maxLength={
              isPublic ? INSTAGRAM_COMMENT_MAX : INSTAGRAM_TEXT_MAX_BYTES
            }
            error={
              budget.isOver
                ? t(`tooLong.${budget.unit}`, { max: budget.max })
                : undefined
            }
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            data-cy="interaction-reply-field"
          />
          <Text fontSize="xs" color="text.muted" textAlign="end">
            {t(`counter.${budget.unit}`, {
              used: budget.used,
              max: budget.max,
            })}
          </Text>
        </Stack>
      </chakra.form>
    </AppModal>
  );
}
