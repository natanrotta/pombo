import { useEffect, useState } from "react";
import { Button, chakra, Icon, Image } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiDownload, FiEye } from "@/shared/components/icons";
import { downloadBlob } from "@/shared/utils/download";
import { useDownloadMedia } from "@/modules/conversations/presentation/hooks/useConversations";
import { mediaPreview } from "@/modules/conversations/presentation/utils/mediaPreview";
import type {
  ChatMessage,
  ChatRef,
} from "@/modules/conversations/domain/entities/Conversation";

interface MessageMediaProps {
  deviceId: string;
  deviceType: ChatRef["type"];
  message: ChatMessage;
}

/** The file of a message, fetched only when asked for. Images and audio open
 *  here; the rest is downloaded. */
export function MessageMedia({
  deviceId,
  deviceType,
  message,
}: MessageMediaProps) {
  const { t } = useTranslation("conversations");
  const download = useDownloadMedia({ deviceId, type: deviceType });
  const [url, setUrl] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const media = message.content?.media;
  const preview = mediaPreview(media?.mimeType);

  const handleOpen = () =>
    download.mutate(message.id, {
      onSuccess: (file) => {
        if (preview) {
          setUrl(
            URL.createObjectURL(new Blob([file], { type: preview.mimeType })),
          );
        } else {
          downloadBlob(media?.fileName ?? `pingo-${message.id}`, file);
        }
      },
    });

  if (url && preview?.kind === "image") {
    return (
      <Image
        src={url}
        alt={t(`type.${message.type}`)}
        maxH="320px"
        borderRadius="md"
      />
    );
  }
  if (url) {
    return <chakra.audio controls src={url} maxW="full" />;
  }
  return (
    <Button
      variant="outline"
      size="xs"
      alignSelf="flex-start"
      loading={download.isPending}
      onClick={handleOpen}
    >
      <Icon>{preview ? <FiEye /> : <FiDownload />}</Icon>
      {media?.fileName ?? t(preview ? "media.open" : "media.download")}
    </Button>
  );
}
