import { useState } from "react";
import { Icon, IconButton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { OFFICIAL_CAPTION_MAX, OFFICIAL_TEXT_MAX } from "@pingo/shared-types";
import { FiFileText, FiPaperclip } from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import { canSendNow, type OfficialDevice } from "@/modules/devices";
import {
  FilePicker,
  MediaUploadStatus,
  useMediaUpload,
  type OfficialMediaType,
} from "@/modules/official";
import { MessageInput } from "@/modules/conversations/presentation/components/MessageInput";
import { MessagingWindowBar } from "@/modules/conversations/presentation/components/MessagingWindowBar";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import type { ReplyContent } from "@/modules/conversations/presentation/utils/replyContent";

const ATTACHMENTS: readonly OfficialMediaType[] = [
  "image",
  "document",
  "audio",
];

interface OfficialComposerProps {
  device: OfficialDevice;
  messagingWindow: MessagingWindow;
  onSend: (content: ReplyContent) => void;
  onChooseTemplate: () => void;
}

/** Writes to an official conversation: a text or one file while the window is
 *  open, and a template at any time. What was written stays when it closes. */
export function OfficialComposer({
  device,
  messagingWindow,
  onSend,
  onChooseTemplate,
}: OfficialComposerProps) {
  const { t } = useTranslation("conversations");
  const { t: tOfficial } = useTranslation("official");
  const [text, setText] = useState("");
  const upload = useMediaUpload(device.id, ATTACHMENTS);

  const message = text.trim();
  const isBlocked = !canSendNow(device);
  const isLocked = isBlocked || messagingWindow.state !== "open";
  const isAudio = upload.file?.type === "audio";
  const maxLength =
    upload.file && !isAudio ? OFFICIAL_CAPTION_MAX : OFFICIAL_TEXT_MAX;
  // A text that was already there can be too long for a caption.
  const isTooLong = !isAudio && message.length > maxLength;
  const isReady = upload.file ? upload.media !== null : message !== "";

  const handleSend = () => {
    if (!upload.media) {
      onSend({ type: "text", text: message });
      setText("");
      return;
    }
    // An audio goes alone: the text waits for the next message.
    onSend({
      type: "media",
      media: upload.media,
      caption: isAudio ? undefined : message,
    });
    if (!isAudio) setText("");
    upload.clear();
  };

  return (
    <Stack gap={2} p={3} borderTopWidth="1px" borderColor="border.subtle">
      {isBlocked ? (
        <Notice tone="warning">{t("reply.blocked")}</Notice>
      ) : (
        <MessagingWindowBar
          {...messagingWindow}
          onChooseTemplate={onChooseTemplate}
        />
      )}
      <MediaUploadStatus {...upload} />
      {isTooLong && (
        <Notice tone="warning">
          {t("reply.captionTooLong", { max: maxLength })}
        </Notice>
      )}
      <MessageInput
        text={text}
        onChange={setText}
        onSend={handleSend}
        canSend={isReady && !isLocked && !isTooLong}
        maxLength={maxLength}
        disabled={isLocked || isAudio}
        placeholder={
          isLocked
            ? t("reply.locked")
            : isAudio
              ? t("reply.noCaption")
              : upload.file
                ? t("reply.caption")
                : undefined
        }
        actions={
          <>
            <FilePicker
              ariaLabel={t("reply.attach")}
              allowed={ATTACHMENTS}
              onChoose={upload.choose}
            >
              {(open) => (
                <IconButton
                  variant="ghost"
                  aria-label={t("reply.attach")}
                  disabled={isLocked}
                  onClick={open}
                >
                  <Icon>
                    <FiPaperclip />
                  </Icon>
                </IconButton>
              )}
            </FilePicker>
            <IconButton
              variant="ghost"
              aria-label={tOfficial("action.choose_template")}
              title={tOfficial("action.choose_template")}
              disabled={isBlocked}
              onClick={onChooseTemplate}
            >
              <Icon>
                <FiFileText />
              </Icon>
            </IconButton>
          </>
        }
      />
    </Stack>
  );
}
