import { Button, chakra, Icon } from "@chakra-ui/react";
import { useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { FiDownload } from "@/shared/components/icons";
import { AppModal } from "@/shared/components/ui/AppModal";
import { BubbleMediaState } from "./BubbleMediaState";
import { safeMediaSrc } from "./bubbleKind";
import { useMediaLoad } from "./useMediaLoad";

export type ViewerKind = "image" | "video" | "gif" | "sticker";

interface MediaViewerProps {
  isOpen: boolean;
  onClose: () => void;
  kind: ViewerKind;
  /** The file (already checked by the bubble; checked again here). */
  src: string;
  /** A video file (a video, or a GIF that WhatsApp sent as one). */
  isVideo: boolean;
  /** What it is ("Imagem", "GIF"): the title of the dialog. */
  title: string;
  /** The message's caption, under the picture. */
  caption?: string;
  /** Suggested to the browser when it is downloaded. */
  fileName?: string;
}

/**
 * A message's picture, video, GIF or sticker at full size, in a dialog: Esc,
 * the close button or a click outside close it, and the focus goes back to
 * the picture in the conversation. A video plays with its controls, since the
 * reader asked for it; a GIF loops without sound, and with less motion it
 * waits with its controls. The file can be downloaded from here. One that
 * does not load says so, with a retry, in the box it would take.
 */
export function MediaViewer({
  isOpen,
  onClose,
  kind,
  src: rawSrc,
  isVideo,
  title,
  caption,
  fileName,
}: MediaViewerProps) {
  const { t } = useTranslation("common");
  const src = safeMediaSrc(rawSrc);
  if (!src) return null;

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="lg"
      cancelActionLabel={t("actions.close")}
      footerLeft={
        <Button asChild variant="outline" size="sm">
          <a
            href={src}
            download={fileName ?? ""}
            target="_blank"
            rel="noopener noreferrer"
            data-cy="media-viewer-download"
          >
            <Icon boxSize="3.5" aria-hidden>
              <FiDownload />
            </Icon>
            {t("chat.viewer.download")}
          </a>
        </Button>
      }
    >
      <chakra.figure
        data-cy="media-viewer"
        data-kind={kind}
        display="flex"
        flexDirection="column"
        gap="3"
        m="0"
      >
        <ViewerMedia
          kind={kind}
          src={src}
          isVideo={isVideo}
          title={title}
          caption={caption}
        />
        {caption ? (
          <chakra.figcaption
            textStyle="body"
            color="text.primary"
            whiteSpace="pre-wrap"
            overflowWrap="anywhere"
          >
            {caption}
          </chakra.figcaption>
        ) : null}
      </chakra.figure>
    </AppModal>
  );
}

/**
 * The file in the dialog. It is mounted only while the dialog is open, so a
 * file that did not load is tried again each time the dialog opens.
 */
function ViewerMedia({
  kind,
  src,
  isVideo,
  title,
  caption,
}: Pick<MediaViewerProps, "kind" | "src" | "isVideo" | "title" | "caption">) {
  const isReduced = useReducedMotion() ?? false;
  const load = useMediaLoad(src, undefined);
  const isGif = kind === "gif";

  return (
    <chakra.span
      position="relative"
      display="flex"
      alignItems="center"
      justifyContent="center"
      minH="40"
      borderRadius="lg"
      overflow="hidden"
      bg={kind === "sticker" ? "chat.bg" : "bg.ink"}
    >
      {load.state !== "ready" ? (
        <BubbleMediaState state={load.state} onRetry={load.retry} />
      ) : isVideo ? (
        <chakra.video
          key={load.attempt}
          src={src}
          onError={load.onError}
          aria-label={title}
          controls={!isGif || isReduced}
          autoPlay={!isGif || !isReduced}
          loop={isGif}
          muted={isGif}
          playsInline
          w="full"
          maxH="70vh"
          objectFit="contain"
        />
      ) : (
        <chakra.img
          key={load.attempt}
          src={src}
          alt={caption || title}
          onError={load.onError}
          maxW="full"
          maxH="70vh"
          objectFit="contain"
        />
      )}
    </chakra.span>
  );
}
