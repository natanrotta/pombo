import { useState } from "react";
import { Flex, Icon, IconButton, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { INSTAGRAM_TEXT_MAX_BYTES } from "@pingo/shared-types";
import { FiImage } from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import { canSendNow, type InstagramDevice } from "@/modules/devices";
import { FilePicker, MediaUploadStatus } from "@/modules/official";
import {
  INSTAGRAM_IMAGE_ACCEPT,
  messageBudget,
  useInstagramImageUpload,
} from "@/modules/instagram";
import { MessageInput } from "@/modules/conversations/presentation/components/MessageInput";
import { MessagingWindowBar } from "@/modules/conversations/presentation/components/MessagingWindowBar";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import type { InstagramReplyContent } from "@/modules/conversations/presentation/utils/instagramReplyContent";

const IMAGE_ONLY = ["image"] as const;

interface InstagramComposerProps {
  device: InstagramDevice;
  messagingWindow: MessagingWindow;
  /** The chat only has comments and mentions: nothing can be sent there. */
  isPublicOnly?: boolean;
  onSend: (content: InstagramReplyContent) => void;
}

/** Writes to an Instagram conversation: a text or one image, only while the
 *  24 h window is open. Meta counts a text in bytes, so the counter does too.
 *  What was written stays when the window closes. */
export function InstagramComposer({
  device,
  messagingWindow,
  isPublicOnly = false,
  onSend,
}: InstagramComposerProps) {
  const { t } = useTranslation("conversations");
  const [text, setText] = useState("");
  const upload = useInstagramImageUpload(device.id);

  const message = text.trim();
  const budget = messageBudget(text);
  const isBlocked = !canSendNow(device);
  const isLocked = isBlocked || messagingWindow.state !== "open";
  const isReady = upload.file
    ? upload.media !== null
    : message !== "" && !budget.isOver;

  const handleSend = () => {
    if (upload.media && upload.file) {
      // An image goes alone: the text waits for the next message.
      onSend({
        type: "image",
        media: upload.media,
        fileName: upload.file.name,
      });
      upload.clear();
      return;
    }
    onSend({ type: "text", text: message });
    setText("");
  };

  return (
    <Stack gap={2} p={3} borderTopWidth="1px" borderColor="border.subtle">
      {isBlocked ? (
        <Notice tone="warning">{t("reply.blocked")}</Notice>
      ) : isPublicOnly ? (
        <Notice tone="info">{t("reply.publicOnly")}</Notice>
      ) : (
        <MessagingWindowBar {...messagingWindow} hasTemplates={false} />
      )}
      <MediaUploadStatus {...upload} />
      {budget.isOver && !upload.file && (
        <Notice tone="warning">
          {t("reply.tooManyBytes", { max: INSTAGRAM_TEXT_MAX_BYTES })}
        </Notice>
      )}
      <MessageInput
        text={text}
        onChange={setText}
        onSend={handleSend}
        canSend={isReady && !isLocked}
        // Never fewer bytes than characters: the counter tells the rest.
        maxLength={INSTAGRAM_TEXT_MAX_BYTES}
        disabled={isLocked || upload.file !== null}
        placeholder={
          isLocked
            ? t("reply.lockedInstagram")
            : upload.file
              ? t("reply.imageAlone")
              : undefined
        }
        actions={
          <FilePicker
            ariaLabel={t("reply.attachImage")}
            allowed={IMAGE_ONLY}
            accept={INSTAGRAM_IMAGE_ACCEPT}
            onChoose={upload.choose}
          >
            {(open) => (
              <IconButton
                variant="ghost"
                aria-label={t("reply.attachImage")}
                disabled={isLocked}
                onClick={open}
              >
                <Icon>
                  <FiImage />
                </Icon>
              </IconButton>
            )}
          </FilePicker>
        }
      />
      {!upload.file && (
        <Flex justify="flex-end">
          <Text
            textStyle="numeric"
            fontSize="2xs"
            color={budget.isOver ? "status.error.fg" : "text.muted"}
            data-cy="instagram-byte-counter"
          >
            {t("reply.bytes", { used: budget.used, max: budget.max })}
          </Text>
        </Flex>
      )}
    </Stack>
  );
}
