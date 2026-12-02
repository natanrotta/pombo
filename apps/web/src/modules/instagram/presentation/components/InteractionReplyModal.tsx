import { useState } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { useNotify } from "@/shared/hooks/useNotify";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import type {
  InstagramInteraction,
  ReplyKind,
} from "@/modules/instagram/domain/entities/Instagram";
import { useReplyInteraction } from "@/modules/instagram/presentation/hooks/useInstagramInteractions";
import {
  commentBudget,
  messageBudget,
} from "@/modules/instagram/presentation/utils/instagramText";

interface InteractionReplyModalProps {
  interaction: InstagramInteraction;
  kind: ReplyKind;
  onClose: () => void;
}

/** Writes one answer. Mount it with the interaction and the kind as `key`:
 *  its idempotency key belongs to this answer, so a try again never posts it
 *  twice. */
export function InteractionReplyModal({
  interaction,
  kind,
  onClose,
}: InteractionReplyModalProps) {
  const { t } = useTranslation("instagram");
  const { showSuccess } = useNotify();
  const reply = useReplyInteraction();
  const [text, setText] = useState("");
  // One key per answer: a retry with no reply posts nothing twice. A refusal
  // is final for its key, so trying again after one takes a new key.
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const budget = kind === "PUBLIC" ? commentBudget(text) : messageBudget(text);
  const isEmpty = text.trim() === "";

  const handleSend = () => {
    reply.mutate(
      { interaction, kind, text: text.trim(), idempotencyKey },
      {
        onSuccess: () => {
          showSuccess(t(`replied.${kind}`));
          onClose();
        },
        onError: (error) => {
          if (
            error instanceof AppError &&
            error.code === ErrorCodes.META_REQUEST_FAILED
          ) {
            setIdempotencyKey(newIdempotencyKey());
          }
        },
      },
    );
  };

  return (
    <AppModal
      isOpen
      onClose={onClose}
      title={t(`replyTitle.${kind}`)}
      primaryActionLabel={t("action.send")}
      onPrimaryAction={handleSend}
      isPrimaryLoading={reply.isPending}
      isPrimaryDisabled={isEmpty || budget.isOver}
    >
      <Stack gap={3}>
        <Text textStyle="caption" color="text.muted">
          {t(`replyHelp.${kind}`, {
            username: interaction.username ?? t("unknownUser"),
          })}
        </Text>
        {interaction.text && (
          <Text
            fontSize="sm"
            color="text.secondary"
            whiteSpace="pre-wrap"
            wordBreak="break-word"
            lineClamp={4}
          >
            {interaction.text}
          </Text>
        )}
        <TextAreaField
          label={t("replyLabel")}
          value={text}
          onChange={setText}
          rows={4}
          autoFocus
          error={
            budget.isOver
              ? t(`tooLong.${budget.unit}`, { max: budget.max })
              : undefined
          }
        />
        <Text
          textStyle="numeric"
          fontSize="xs"
          color={budget.isOver ? "status.error.fg" : "text.muted"}
          alignSelf="flex-end"
          aria-live="polite"
        >
          {t(`counter.${budget.unit}`, { used: budget.used, max: budget.max })}
        </Text>
      </Stack>
    </AppModal>
  );
}
