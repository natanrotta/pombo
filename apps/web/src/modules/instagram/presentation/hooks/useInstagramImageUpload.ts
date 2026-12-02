import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { repositories } from "@/core/di/repositories";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { InstagramMedia } from "@/modules/instagram/domain/entities/Instagram";
import {
  checkInstagramImage,
  INSTAGRAM_IMAGE_MAX_MB,
} from "@/modules/instagram/presentation/utils/instagramImage";

interface UploadArgs {
  deviceId: string;
  file: File;
  mimeType: string;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

function useUploadImage() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ deviceId, file, mimeType, ...options }: UploadArgs) =>
      repositories.instagram.uploadImage(deviceId, file, mimeType, options),
    // It would keep the file in memory.
    gcTime: 0,
    onError: (error, { signal }) => {
      // Who cancelled it knows.
      if (!signal.aborted) handleError(error);
    },
  });
}

export interface InstagramImageUpload {
  /** What was chosen, from the start of the upload. Always an image. */
  file: { name: string; size: number; type: "image" } | null;
  /** From 0 to 1; `null` when nothing is being uploaded. */
  progress: number | null;
  /** Ready to be sent. */
  media: InstagramMedia | null;
  /** Why the file was not accepted here, or that its upload failed. */
  error: string | null;
  choose: (file: File) => void;
  /** Cancels the upload, or takes the file away. */
  clear: () => void;
}

/**
 * One image for one direct message. It is uploaded as soon as it is chosen,
 * so that the send itself is quick and can be tried again with no new upload.
 * The same states as the official upload, so its status component shows it.
 */
export function useInstagramImageUpload(
  deviceId: string,
): InstagramImageUpload {
  const { t } = useTranslation("official");
  const { mutate, reset } = useUploadImage();
  const [file, setFile] = useState<InstagramImageUpload["file"]>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [media, setMedia] = useState<InstagramMedia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  // Nobody would use a file that arrives after this.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    reset();
    setFile(null);
    setProgress(null);
    setMedia(null);
    setError(null);
  }, [reset]);

  const choose = useCallback(
    (chosen: File) => {
      clear();
      const checked = checkInstagramImage(chosen);
      if (checked.problem) {
        setError(
          t(`file.errors.${checked.problem}`, { max: INSTAGRAM_IMAGE_MAX_MB }),
        );
        return;
      }

      const controller = new AbortController();
      controllerRef.current = controller;
      setFile({ name: chosen.name, size: chosen.size, type: "image" });
      setProgress(0);
      mutate(
        {
          deviceId,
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
            reset();
          },
          onError: () => {
            if (controller.signal.aborted) return;
            setFile(null);
            setProgress(null);
            // The toast says why.
            setError(t("file.errors.failed"));
            reset();
          },
        },
      );
    },
    [clear, mutate, reset, deviceId, t],
  );

  return { file, progress, media, error, choose, clear };
}
