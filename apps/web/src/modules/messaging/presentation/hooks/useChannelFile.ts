import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import { repositories } from "@/core/di/repositories";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  SandboxSendType,
  UploadOptions,
  UploadedMedia,
} from "@/modules/messaging/domain/entities/Message";
import {
  checkChannelFile,
  formatLimit,
  sendTypeOfFile,
} from "@/modules/messaging/presentation/utils/channelFile";

interface UploadArgs extends UploadOptions {
  file: File;
  mimeType: string;
}

function useUploadMedia() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ file, mimeType, ...options }: UploadArgs) =>
      repositories.messaging.uploadMedia(file, mimeType, options),
    // It would keep the file in memory.
    gcTime: 0,
    onError: (error, { signal }) => {
      // Who cancelled it knows.
      if (!signal.aborted) handleError(error);
    },
  });
}

export interface ChannelFile {
  /** What was chosen, from the start of the upload. */
  file: { name: string; size: number; mimeType: string } | null;
  /** The chosen file in this browser, for the preview. Lives as long as
   *  whoever chose it, because what was sent keeps showing it. */
  src: string | null;
  /** From 0 to 1; `null` when nothing is being uploaded. */
  progress: number | null;
  /** Ready to be sent. */
  media: UploadedMedia | null;
  /** Why the channel does not take the file, or that its upload failed. */
  error: string | null;
  choose: (file: File) => void;
  /** Cancels the upload, or takes the file away. */
  clear: () => void;
}

/**
 * The file of one send. It is checked against what the channel takes for this
 * type (`CHANNEL_MEDIA`) before anything goes up, then uploaded once
 * (`POST /media`), so that a burst of the Sandbox sends it again without
 * another upload.
 *
 * @param type the type of the send; `null` sends the file as what it is (an
 *   image as an image), as the composer of a conversation does.
 * @param onChange called with the uploaded file, and with `null` when there is
 *   none any more. Must be stable.
 */
export function useChannelFile(
  type: SandboxSendType | null,
  channel: DeviceType,
  onChange: (media: UploadedMedia | null) => void,
): ChannelFile {
  const { t } = useTranslation("sandbox");
  const { mutate, reset } = useUploadMedia();
  const [file, setFile] = useState<ChannelFile["file"]>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [media, setMedia] = useState<UploadedMedia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const urlsRef = useRef<string[]>([]);

  // Nobody would use a file that arrives after this, nor see its preview.
  useEffect(
    () => () => {
      controllerRef.current?.abort();
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    reset();
    setFile(null);
    setSrc(null);
    setProgress(null);
    setMedia(null);
    setError(null);
    onChange(null);
  }, [reset, onChange]);

  const choose = useCallback(
    (chosen: File) => {
      clear();
      const kind = type ?? sendTypeOfFile(chosen, channel);
      const checked = kind
        ? checkChannelFile(chosen, kind, channel)
        : ({ problem: "type" } as const);
      if (checked.problem) {
        setError(
          t(`file.errors.${checked.problem}`, {
            max:
              checked.problem === "size" ? formatLimit(checked.maxBytes) : "",
          }),
        );
        return;
      }

      const controller = new AbortController();
      controllerRef.current = controller;
      const url = URL.createObjectURL(chosen);
      urlsRef.current.push(url);
      setFile({
        name: chosen.name,
        size: chosen.size,
        mimeType: checked.mimeType,
      });
      setSrc(url);
      setProgress(0);
      mutate(
        {
          file: chosen,
          mimeType: checked.mimeType,
          signal: controller.signal,
          onProgress: (value) => {
            if (!controller.signal.aborted) setProgress(value);
          },
        },
        {
          onSuccess: (uploaded) => {
            if (controller.signal.aborted) return;
            setProgress(null);
            setMedia(uploaded);
            onChange(uploaded);
            reset();
          },
          onError: () => {
            if (controller.signal.aborted) return;
            setFile(null);
            setSrc(null);
            setProgress(null);
            // The toast says why.
            setError(t("file.errors.failed"));
            reset();
          },
        },
      );
    },
    [clear, type, channel, mutate, reset, onChange, t],
  );

  return { file, src, progress, media, error, choose, clear };
}
